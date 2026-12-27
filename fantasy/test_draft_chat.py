"""Verify group deliveries without connecting to Telegram."""

import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from aiogram.exceptions import TelegramBadRequest, TelegramRetryAfter

from . import draft_chat
from .service import Server, Store
from .test_fantasy import fixture
from .test_slow_draft import at


class DraftChat(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "league.sqlite"
        self.t = at(1, 22, 30)
        for ctx in (
            patch("fantasy.service.now", side_effect=lambda: self.t),
            patch.dict(os.environ, FANTASY_CHAT_ID="-100777", FANTASY_DRAFT_CHAT_ID=""),
        ):
            ctx.start()
            self.addCleanup(ctx.stop)
        self.bot = AsyncMock()
        self.open_db()
        cat = fixture()
        cat["players"]["1"].update(name="Breece Hall", team="NYJ")
        self.db.catalog(cat)
        self.code = self.db.change(
            "",
            99,
            True,
            dict(
                action="create",
                name="MEGA & Friends",
                n=2,
                week=6,
                end=18,
                seconds=14400,
            ),
            self.t,
        )
        for uid, name in [(11, "Wolves"), (22, "Heat <Miami>")]:
            self.act("join", uid, name=name)
        self.db.remember(SimpleNamespace(id=11, username="demo_coach"), 1)
        self.act("order", fixed=True, order=[0, 1])

    def open_db(self):
        self.db = Store(self.path)
        self.addCleanup(self.db.db.close)
        self.server = Server(self.db, None, self.bot)

    @property
    def s(self):
        return self.db.rooms[self.code]

    def act(self, action, uid=99, **extra):
        self.db.change(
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
    def posts(self):
        return [
            call.args[1]
            for call in self.bot.send_message.await_args_list
            if call.args[0] < 0
        ]

    async def tick(self, t=None):
        if t is not None:
            self.t = t
        for _ in range(2):
            self.server.draft_tick(self.t)
        await asyncio.gather(*self.server.tasks)

    async def test_start_manual_pick_and_same_team_again(self):
        self.start()
        self.assertNotIn("draftPost", self.db.view(11, False, self.code)["room"])
        self.assertNotIn("-100777", json.dumps(self.db.view(99, True, self.code)))
        await self.tick()
        self.assertIn("Драфт начался", self.posts[0])
        self.assertIn("MEGA &amp; Friends", self.posts[0])
        self.assertIn('href="tg://user?id=11">@demo_coach</a>', self.posts[0])
        self.assertEqual(self.bot.send_message.await_args.args[0], -100777)
        self.assertEqual(self.bot.send_message.await_args.kwargs["parse_mode"], "HTML")
        self.act("queue", 11, id="23")
        self.act("pick", 11, id="1", at=0)
        rev = self.s["rev"]
        await self.tick()
        self.assertEqual(rev, self.s["rev"])
        post = self.posts[1]
        self.assertIn("1.01", post)
        self.assertIn("Wolves (demo_coach)", post)
        self.assertIn("<b>Breece Hall</b> · RB · NYJ", post)
        self.assertIn('href="tg://user?id=22">Heat &lt;Miami&gt;</a>', post)
        self.assertIn("1.02", post)
        self.assertIn("02.12 в 11:30:00 МСК", post)
        self.assertNotIn("Player 23", post)
        self.assertNotIn(self.code, post)
        self.assertNotIn(self.s["draftLink"], post)
        self.assertEqual(post.count("tg://"), 1)
        self.act("pick", 22, id="0", at=1)
        await self.tick()
        self.assertIn("снова твой ход", self.posts[2])
        self.assertIn("2.01", self.posts[2])
        await self.tick()
        self.assertEqual(len(self.posts), 3)

    async def test_night_and_back_to_back_bot_picks(self):
        self.t = at(2, 1)
        self.act("remove", team=1)
        self.act("plan", draftAt=0, fillBot=True, minHumans=1)
        self.start()
        await self.tick()
        self.assertFalse(self.posts)
        await self.tick(at(2, 9))
        self.assertIn("@demo_coach", self.posts[0])
        self.act("queue", 11, id="1")
        await self.tick(at(2, 13))
        self.assertEqual(len(self.posts), 2)
        text = self.posts[-1]
        self.assertIn("Breece Hall", text)
        self.assertEqual(text.count("MEGA Bot"), 2)
        self.assertEqual(text.count("· Автопик"), 3)
        self.assertEqual(text.count("tg://"), 1)
        self.assertIn("id=11", text)
        self.assertIn("2.02", text)
        self.assertNotIn("id=-1", text)

    async def test_fast_timer_and_finish(self):
        self.act("seconds", seconds=30)
        self.start()
        await self.tick()
        for _ in range(24):
            await self.tick(self.s["deadline"])
        self.assertEqual(len(self.posts), 25)
        self.assertEqual(self.s["stage"], "season")
        self.assertIn("12.02", self.posts[-1])
        self.assertIn("Драфт завершён", self.posts[-1])
        self.assertNotIn("tg://", self.posts[-1])
        self.assertNotIn("draftPost", self.s)

    async def test_paused_force_and_undo(self):
        self.start()
        await self.tick()
        self.act("pause")
        self.act("forcePick")
        await self.tick()
        self.assertIn("на паузе", self.posts[1])
        self.assertNotIn("tg://", self.posts[1])
        await self.tick()
        self.assertEqual(len(self.posts), 2)
        self.act("resume")
        await self.tick()
        self.assertIn("id=22", self.posts[2])
        self.assertNotIn("Player 0", self.posts[2])
        self.act("pause")
        self.act("undo")
        await self.tick()
        self.assertIn("отменил", self.posts[3])
        self.assertNotIn("tg://", self.posts[3])
        self.act("resume")
        await self.tick()
        self.assertIn("id=11", self.posts[4])
        self.act("pick", 11, id="1", at=0)
        await self.tick()
        self.assertIn("Breece Hall", self.posts[5])

    async def test_restart_no_replay_and_no_loss(self):
        self.start()
        await self.tick()
        self.act("pick", 11, id="1", at=0)
        for _ in range(2):
            self.db.db.close()
            self.open_db()
            await self.tick()
        self.assertEqual(len(self.posts), 2)
        self.assertIn("Breece Hall", self.posts[1])

    async def test_busy_delivery_keeps_new_pick_and_pings_current_owner(self):
        self.start()
        await self.tick()
        self.act("pick", 11, id="1", at=0)

        async def next_pick(*args, **kwargs):
            self.act("pick", 22, id="2", at=1)
            self.act("pick", 22, id="3", at=2)

        self.bot.send_message.side_effect = next_pick
        await self.tick()
        self.bot.send_message.side_effect = None
        await self.tick()
        self.assertEqual(len(self.posts), 3)
        self.assertNotIn("Breece Hall", self.posts[2])
        self.assertIn("Player 2", self.posts[2])
        self.assertIn("Player 3", self.posts[2])
        self.assertIn("id=11", self.posts[2])
        self.assertNotIn("id=22", self.posts[2])

    async def test_toggle_permissions_and_no_old_picks(self):
        with self.assertRaises(ValueError):
            self.act("draftBroadcast", 22, enabled=False)
        self.act("draftBroadcast", enabled=False)
        self.start()
        self.act("pick", 11, id="1", at=0)
        await self.tick()
        self.assertFalse(self.posts)
        self.act("draftBroadcast", enabled=True)
        self.act("pick", 22, id="3", at=1)
        await self.tick()
        self.assertEqual(len(self.posts), 1)
        self.assertNotIn("Breece Hall", self.posts[0])
        self.assertIn("Player 3", self.posts[0])

    async def test_change_target_does_not_forward_pending_data(self):
        self.start()
        self.db.db.close()
        os.environ["FANTASY_DRAFT_CHAT_ID"] = "-100555"
        self.open_db()
        await self.tick()
        self.assertFalse(self.posts)
        self.act("pick", 11, id="1", at=0)
        await self.tick()
        self.assertEqual(self.bot.send_message.await_args.args[0], -100555)
        self.assertNotIn("Драфт начался", self.posts[0])

    async def test_disabled_has_no_effect_on_private_notices(self):
        os.environ["FANTASY_DRAFT_CHAT_ID"] = "0"
        self.db.db.close()
        self.open_db()
        self.act("notify", 11)
        self.start()
        await self.tick()
        self.assertEqual(len(self.posts), 0)
        self.assertEqual(self.bot.send_message.await_args.args[0], 11)
        self.assertFalse(self.db.view(99, True, self.code)["room"]["draftChatReady"])
        self.assertNotIn("draftPost", self.s)

    async def test_limited_retry_uses_latest_turn(self):
        self.start()
        self.bot.send_message.side_effect = [
            TelegramRetryAfter(method=None, message="slow down", retry_after=5),
            None,
        ]
        with self.assertLogs("mega.fantasy", level="WARNING"):
            await self.tick()
        self.act("pick", 11, id="1", at=0)
        await self.tick(self.t + 4)
        self.assertEqual(len(self.posts), 1)
        await self.tick(self.t + 1)
        self.assertEqual(len(self.posts), 2)
        self.assertIn("Breece Hall", self.posts[1])
        self.assertIn("id=22", self.posts[1])
        self.assertNotIn("id=11", self.posts[1])

    async def test_bad_mention_falls_back_to_username(self):
        self.start()
        self.bot.send_message.side_effect = [
            TelegramBadRequest(method=None, message="USER_ID_INVALID"),
            None,
        ]
        await self.tick()
        self.assertIn("@demo_coach", self.posts[-1])
        self.assertNotIn("tg://", self.posts[-1])
        self.assertNotIn("draftPost", self.s)

    async def test_no_public_dest_without_explicit_chat(self):
        os.environ["FANTASY_CHAT_ID"] = ""
        os.environ["RECAP_CHAT_ID"] = "-123"
        self.assertFalse(draft_chat.destination())
        with self.assertLogs("mega.fantasy", level="WARNING"):
            os.environ["FANTASY_DRAFT_CHAT_ID"] = "invalid"
            self.assertFalse(draft_chat.destination())
