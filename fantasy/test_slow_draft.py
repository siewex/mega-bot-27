"""Accelerated draft days, isolated SQLite and a fake Telegram transport."""

import asyncio
import os
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import AsyncMock, patch

from aiogram.exceptions import TelegramBadRequest

from . import draft_clock as clock
from .service import Server, Store
from .test_fantasy import fixture


def at(day, hour, minute=0, second=0):
    return int(
        datetime(2026, 12, day, hour, minute, second, tzinfo=clock.MOSCOW).timestamp()
    )


class Clock(unittest.TestCase):
    def test_exact_bedtime_and_wake(self):
        window = clock.DEFAULT_NIGHT
        self.assertEqual(clock.wake_at(window, at(2, 0)), at(2, 9))
        self.assertFalse(clock.wake_at(window, at(2, 9)))
        self.assertEqual(clock.finish(window, at(1, 20), 14400), at(2, 9))
        self.assertEqual(clock.finish(window, at(2, 4), 14400), at(2, 13))
        self.assertEqual(clock.finish(None, at(1, 23), 14400), at(2, 3))

    def test_custom_quiet_hours_and_multiple_nights(self):
        window = [23 * 60 + 30, 8 * 60 + 15]
        self.assertEqual(clock.finish(window, at(1, 22, 45), 14400), at(2, 11, 30))
        self.assertEqual(clock.wake_at(window, at(1, 23, 45)), at(2, 8, 15))
        self.assertEqual(clock.finish([12 * 60, 10 * 60], at(1, 11), 14400), at(3, 11))

    def test_matches_a_minute_by_minute_count(self):
        for start, end in ((0, 540), (1330, 420), (153, 247), (12 * 60, 10 * 60)):
            for hour in (0, 8, 12, 22, 23):
                t = at(3, hour, 7)
                window = [start, end]
                s = dict(night=window, seconds=14400)
                clock.begin(s, t)
                left = 240
                while True:
                    m = (t // 60 + 180) % 1440
                    paused = start <= m < end if start < end else m >= start or m < end
                    self.assertEqual(clock.remaining(s, t), left * 60)
                    if not paused:
                        if not left:
                            break
                        left -= 1
                    t += 60
                self.assertEqual(s["deadline"], t)


class SlowDraft(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "league.sqlite"
        self.t = at(1, 22, 30)
        fake_time = patch("fantasy.service.now", side_effect=lambda: self.t)
        fake_time.start()
        self.addCleanup(fake_time.stop)
        env = patch.dict(os.environ, FANTASY_URL="", FANTASY_DRAFT_CHAT_ID="0")
        env.start()
        self.addCleanup(env.stop)
        self.bot = AsyncMock()
        self.open_db()
        self.db.catalog(fixture())
        self.code = self.db.change(
            "",
            99,
            True,
            dict(action="create", name="MEGA", n=2, week=6, end=18, seconds=14400),
            self.t,
        )
        for i in [1, 2]:
            self.act("join", i, name=f"Club {i}")
        self.act("order", fixed=True, order=[0, 1])

    def open_db(self):
        self.db = Store(self.path)
        self.addCleanup(self.db.db.close)
        self.server = Server(self.db, None, self.bot)

    @property
    def s(self):
        return self.db.rooms[self.code]

    def act(self, action, uid=99, **extra):
        return self.db.change(
            self.code,
            uid,
            uid == 99,
            dict(action=action, rev=self.s["rev"], **extra),
            self.t,
        )

    def start(self):
        self.db.update_week(2, 6, dict(stamp=self.t, done=0, total=16, scores={}))
        self.act("start")
        self.server.draft_started(self.code)

    @property
    def messages(self):
        return [call.args for call in self.bot.send_message.await_args_list]

    async def tick(self, t=None):
        if t is not None:
            self.t = t
        self.server.draft_tick(self.t)
        self.server.draft_tick(self.t)
        await asyncio.gather(*self.server.tasks)

    async def test_button_opens_only_for_members(self):
        os.environ["FANTASY_URL"] = "https://example.test/mega/"
        self.act("notify", 1)
        self.start()
        await self.tick()
        markup = self.bot.send_message.await_args.kwargs["reply_markup"]
        url = markup.inline_keyboard[0][0].web_app.url
        link = self.s["draftLink"]
        self.assertEqual(url, f"https://example.test/mega/?draft={link}")
        self.assertNotIn(self.code, url)
        room = self.db.view(1, False, "", draft_link=link)["room"]
        self.assertEqual(room["code"], self.code)
        self.assertNotIn("draftLink", room)
        self.assertIsNone(self.db.view(88, False, "", draft_link=link)["room"])
        self.assertIsNone(self.db.view(1, False, "", draft_link="unknown")["room"])

    async def test_telegram_rejects_button(self):
        os.environ["FANTASY_URL"] = "https://example.test"
        self.bot.send_message.side_effect = [
            TelegramBadRequest(method=None, message="invalid web app"),
            None,
        ]
        self.act("notify", 1)
        with self.assertLogs("mega.fantasy", level="WARNING"):
            self.start()
            await self.tick()
        self.assertEqual(self.s["turnClock"]["sent"], 1)
        self.assertTrue(self.messages[-1][1].endswith("/fantasy"))

    async def test_clock_alerts_restart_and_queue(self):
        self.act("notify", 1)
        self.start()
        version = self.s["rev"]
        await self.tick()
        self.assertEqual(self.s["deadline"], at(2, 11, 30))
        self.assertEqual(len(self.messages), 1)
        self.assertEqual(self.messages[0][0], 1)
        self.assertIn("пик №1", self.messages[0][1])
        self.assertIn("11:30", self.messages[0][1])
        self.assertEqual(version, self.s["rev"])
        await self.tick(at(2, 0))
        self.db.db.close()
        self.open_db()
        await self.tick(at(2, 4))
        room = self.db.view(1, False, self.code)["room"]
        self.assertNotIn("turnClock", room)
        self.assertEqual(room["pickClock"]["remaining"], 9000)
        self.assertEqual(room["pickClock"]["wake"], at(2, 9))
        with self.assertRaisesRegex(ValueError, "Ночная"):
            self.act("pick", 1, at=0, id="23")
        self.act("queue", 1, id="23")
        await self.tick(at(2, 10, 29, 59))
        self.assertEqual(len(self.messages), 1)
        await self.tick(at(2, 10, 30))
        self.assertEqual(len(self.messages), 2)
        self.assertIn("1 ч", self.messages[-1][1])
        self.db.db.close()
        self.open_db()
        await self.tick(at(2, 11, 29, 59))
        self.assertEqual(len(self.messages), 2)
        self.assertFalse(self.s["picks"])
        await self.tick(at(2, 11, 30))
        self.assertEqual(self.s["picks"], [dict(team=0, id="23", auto=True)])
        self.assertEqual(self.s["deadline"], at(2, 15, 30))
        self.assertEqual(len(self.messages), 2)

    async def test_manual_pause_and_extend_across_night(self):
        self.act("notify", 1)
        self.start()
        await self.tick()
        self.t = at(1, 23)
        self.act("pause")
        self.assertEqual(self.s["left"], 12600)
        self.act("extend")
        await self.tick(at(2, 22))
        self.act("resume")
        self.server.notify(self.code)
        await self.tick()
        self.assertEqual(self.s["deadline"], at(3, 10, 45))
        self.assertEqual(len(self.messages), 1)
        await self.tick(at(3, 9, 45))
        self.assertEqual(len(self.messages), 2)
        self.act("pause")
        self.act("resume")
        await self.tick()
        self.assertEqual(len(self.messages), 2)

    async def test_no_night_alerts_or_autopick(self):
        self.t = at(1, 20)
        self.act("notify", 1)
        self.start()
        await self.tick()
        await self.tick(at(1, 23))
        self.assertEqual(len(self.messages), 2)
        await self.tick(at(2, 0))
        self.assertFalse(self.s["picks"])
        self.assertEqual(clock.remaining(self.s, self.t), 0)
        await self.tick(at(2, 9))
        self.assertEqual(self.s["picks"][0]["id"], "0")

    async def test_scheduled_start_overnight(self):
        self.t = at(2, 1)
        self.act("notify", 1)
        self.act("plan", draftAt=self.t + 30, fillBot=False, minHumans=2)
        self.db.update_week(2, 6, dict(stamp=self.t, total=16, done=0, scores={}))
        await self.tick()
        await self.tick(self.t + 30)
        self.assertEqual(self.s["deadline"], at(2, 13))
        self.assertFalse(self.messages)
        await self.tick(at(2, 9))
        self.assertEqual(len(self.messages), 1)
        self.assertIn("4 ч", self.messages[0][1])

    async def test_first_bot_waits_until_morning(self):
        self.t = at(2, 1)
        self.act("remove", team=1)
        self.act("plan", draftAt=0, fillBot=True, minHumans=1)
        self.act("notify", 1)
        with patch(
            "fantasy.commission.secrets.SystemRandom.shuffle",
            lambda _, slots: slots.reverse(),
        ):
            self.act("lottery")
        self.start()
        await self.tick()
        self.assertFalse(self.messages)
        self.assertFalse(self.s["picks"])
        await self.tick(at(2, 9))
        self.assertTrue(self.s["picks"][0]["auto"])
        self.assertEqual(self.s["deadline"], at(2, 13))
        self.assertIn("пик №2", self.messages[-1][1])

    async def test_back_to_back_snake_and_undo(self):
        self.start()
        self.act("notify", 2)
        self.act("pick", 1, at=0, id="2")
        await self.tick()
        self.act("pick", 2, at=1, id="3")
        await self.tick()
        self.assertEqual([x[0] for x in self.messages], [2, 2])
        self.assertIn("пик №3", self.messages[-1][1])
        self.act("pause")
        self.act("undo")
        self.act("resume")
        await self.tick()
        self.assertIn("пик №2", self.messages[-1][1])
        self.assertEqual(len(self.messages), 3)

    async def test_failed_delivery_retries_without_spam(self):
        self.bot.send_message.side_effect = [TimeoutError(), None]
        self.act("notify", 1)
        with self.assertLogs("mega.fantasy", level="WARNING"):
            self.start()
            await self.tick()
        await self.tick(self.t + 30)
        self.assertEqual(len(self.messages), 1)
        await self.tick(self.t + 31)
        await self.tick(self.t + 120)
        self.assertEqual(len(self.messages), 2)
        self.assertEqual(self.s["turnClock"]["sent"], 1)

    async def test_pick_while_telegram_is_still_sending(self):
        async def make_pick(*args):
            self.act("pick", 1, id="3", at=0)

        self.bot.send_message.side_effect = make_pick
        self.act("notify", 1)
        self.start()
        await self.tick()
        self.assertEqual(len(self.s["picks"]), 1)
        self.assertEqual(self.s["turnClock"]["sent"], 0)

    async def test_catchup_just_one_warning_and_fresh_next_turn(self):
        self.start()
        self.act("notify", 1)
        await self.tick(at(2, 11))
        self.assertEqual(len(self.messages), 1)
        self.assertIn("30 мин", self.messages[0][1])
        await self.tick(at(4, 4))
        self.assertFalse(self.s["picks"])
        await self.tick(at(4, 14))
        self.assertEqual(len(self.s["picks"]), 1)
        self.assertEqual(self.s["deadline"], at(4, 18))

    async def test_settings_apply_on_next_turn_including_old_saves(self):
        self.act("seconds", seconds=90)
        self.start()
        self.s.pop("turnClock")
        self.s.pop("night")
        self.act("seconds", seconds=14400, night=[23 * 60, 8 * 60])
        self.assertEqual(self.s["deadline"], self.t + 90)
        self.assertFalse(clock.slow(self.s))
        self.act("pick", 1, id="1", at=0)
        self.assertEqual(self.s["deadline"], at(2, 11, 30))
        self.act("seconds", seconds=7200, night=None)
        self.assertEqual(clock.night(self.s), [1380, 480])
        self.act("pick", 2, id="2", at=1)
        self.assertEqual(self.s["deadline"], at(2, 0, 30))
        self.assertIsNone(clock.night(self.s))
        self.act("seconds", seconds=75)
        self.act("pick", 2, id="3", at=2)
        self.assertEqual(self.s["deadline"], self.t + 75)

    async def test_config_validation(self):
        with self.assertRaises(ValueError):
            self.act("seconds", 1, seconds=14400)
        for bad in ([20, 20], [0, 1440], [10, False], [0], [0, 1400], "00:00"):
            with self.assertRaises(ValueError):
                self.act("seconds", seconds=14400, night=bad)
        with self.assertRaises(ValueError):
            self.act("seconds", seconds=181)
        self.assertEqual(self.s["night"], [0, 540])

    async def test_all_auto_to_season(self):
        self.start()
        for i in range(24):
            self.assertEqual(len(self.s["picks"]), i)
            await self.tick(self.s["deadline"])
        self.assertEqual(self.s["stage"], "season")
        self.assertNotIn("turnClock", self.s)
        self.assertTrue(all(len(t["roster"]) == 12 for t in self.s["members"]))
        self.assertFalse(self.messages)
