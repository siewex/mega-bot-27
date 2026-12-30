"""Exercise the Telegram path against a private league and an offline bot."""

import asyncio
import json
import os
import unittest
from io import BytesIO
from unittest.mock import AsyncMock, patch

from aiogram.exceptions import TelegramBadRequest, TelegramRetryAfter
from PIL import Image

from . import waiver_chat
from .service import Server
from .test_waivers import WaiverFixture


class WaiverChat(WaiverFixture, unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        env = patch.dict(
            os.environ, FANTASY_CHAT_ID="-100777", FANTASY_WAIVER_CHAT_ID=""
        )
        env.start()
        self.addCleanup(env.stop)
        self.bot = AsyncMock()
        super().setUp()

    def open_db(self):
        super().open_db()
        self.server = Server(self.db, None, self.bot)

    def restart(self):
        self.db.db.close()
        self.open_db()

    async def tick(self, stamp=125):
        for _ in range(2):
            self.server.draft_tick(stamp)
        await asyncio.gather(*self.server.tasks)

    async def test_only_committed_run_with_every_offer_and_no_private_fields(self):
        self.s["name"] = "MEGA & Friends"
        self.s["members"][1]["name"] = "<Team> @test_coach"
        self.db.catalogs[2]["players"]["401"].update(team="AZ", name="New & Player")
        self.offer(0, amount=37)
        self.offer(1, amount=42)
        self.offer(2, amount=42)
        with self.assertRaises(ValueError):
            self.act("waivers", 11)
        await self.tick()
        self.assertNotIn("waiverPosts", self.s)
        self.bot.send_photo.assert_not_called()
        self.act("waivers")
        rev = self.s["rev"]
        for uid in (11, 99):
            view = self.db.view(uid, uid == 99, "AB")
            self.assertTrue(view["room"]["waiverChatReady"])
            self.assertNotIn("waiverPosts", view["room"])
            self.assertNotIn("-100777", json.dumps(view))
        snapshot = json.dumps(self.s["waiverPosts"])
        for attr in ('"budget"', '"drop"', '"uid"', '"left"', '"priority"'):
            self.assertNotIn(attr, snapshot)
        await self.tick()
        self.bot.send_photo.assert_awaited_once()
        photo = self.bot.send_photo.await_args
        self.assertEqual(photo.args[0], -100777)
        self.assertEqual(photo.kwargs["parse_mode"], "HTML")
        with Image.open(BytesIO(photo.args[1].data)) as im:
            self.assertEqual(im.width, 1080)
            im.verify()
        text = photo.kwargs["caption"]
        self.assertIn("MEGA &amp; Friends", text)
        self.assertIn("New &amp; Player", text)
        self.assertIn("✅ Team 2 · <b>$42", text)
        self.assertIn(
            "&lt;Team&gt; @\u200btest_coach · $42 · уступили по приоритету", text
        )
        self.assertIn("Team 0 · $37", text)
        self.assertIn("$42 FAAB", text)
        self.assertNotIn("waiverPosts", self.s)
        self.assertEqual(rev, self.s["rev"])
        self.restart()
        await self.tick()
        self.bot.send_photo.assert_awaited_once()
        self.bot.send_message.assert_not_called()

    async def test_budget_free_and_no_winner(self):
        self.offer(1, amount=80)
        self.offer(1, "405", 50, 2)
        self.offer(1, "409", 15, 1)
        self.offer(0, "405", 0)
        self.act("waivers")
        post = self.s["waiverPosts"][0]
        self.assertEqual((post["count"], post["wins"], post["paid"]), (4, 2, 80))
        await self.tick()
        text = self.bot.send_photo.await_args.kwargs["caption"]
        self.assertIn("✅ Team 0 · <b>$0", text)
        self.assertIn("Team 1 · $50 · не хватило бюджета", text)
        self.assertIn("Без перехода", text)
        self.assertIn("Team 1 · $15 · состав изменился", text)

    async def test_trade_lock_and_cancel_are_private(self):
        for i in range(4):
            self.offer(i, amount=10)
        self.act("cancel", 14, id="401")
        a, b = self.s["members"][:2]
        self.act("offer", 11, team=1, give=[a["roster"][1]], get=[b["roster"][1]])
        self.act("accept", 12, key=self.s["trades"][0]["key"])
        self.act("lock")
        await self.tick()
        self.assertNotIn("waiverPosts", self.s)
        self.bot.send_photo.assert_not_called()
        self.bot.send_message.assert_not_called()

    async def test_destination_disabled_or_changed_no_history_replay(self):
        os.environ["FANTASY_WAIVER_CHAT_ID"] = "0"
        self.restart()
        self.offer(0, amount=10)
        self.act("waivers")
        self.assertFalse(self.db.view(11, False, "AB")["room"]["waiverChatReady"])
        self.assertNotIn("waiverPosts", self.s)
        os.environ["FANTASY_WAIVER_CHAT_ID"] = "-100555"
        self.restart()
        await self.tick()
        self.offer(1, "405", 20)
        self.act("waivers")
        self.assertEqual(self.s["waiverPosts"][0]["chat"], -100555)
        os.environ["FANTASY_WAIVER_CHAT_ID"] = "-100222"
        self.restart()
        await self.tick()
        self.bot.send_photo.assert_not_called()
        self.offer(3, "409", 1)
        self.act("waivers")
        await self.tick()
        photo = self.bot.send_photo.await_args
        self.assertEqual(photo.args[0], -100222)
        self.assertIn("Player 409", photo.kwargs["caption"])
        self.assertNotIn("Player 405", photo.kwargs["caption"])

    async def test_backoff_and_pending_survive_restart(self):
        self.offer(1, amount=12)
        self.act("waivers")
        self.bot.send_photo.side_effect = [
            TelegramRetryAfter(method=None, message="slow down", retry_after=5),
            TimeoutError(),
            None,
        ]
        with self.assertLogs("mega.fantasy", level="WARNING"):
            await self.tick()
            await self.tick(129)
            self.bot.send_photo.assert_awaited_once()
            await self.tick(130)
            await self.tick(132)
        self.assertEqual(self.bot.send_photo.await_count, 2)
        self.restart()
        await self.tick(168)
        self.assertEqual(self.bot.send_photo.await_count, 3)
        self.assertNotIn("waiverPosts", self.s)
        self.assertEqual(self.s["members"][1]["budget"], 88)

    async def test_new_run_while_uploading_preserves_both(self):
        self.offer(0, amount=31)
        self.act("waivers")

        async def change(*args, **kwargs):
            self.offer(2, "405", 19)
            self.act("waivers")
            self.bot.send_photo.side_effect = None

        self.bot.send_photo.side_effect = change
        await self.tick()
        self.assertEqual(len(self.s["waiverPosts"]), 1)
        await self.tick(130)
        self.assertNotIn("waiverPosts", self.s)
        one, two = self.bot.send_photo.await_args_list
        self.assertIn("Player 401", one.kwargs["caption"])
        self.assertIn("Player 405", two.kwargs["caption"])
        self.assertEqual(self.s["members"][2]["budget"], 81)

    async def test_plain_text_fallback_for_missing_assets_or_rejected_photo(self):
        self.offer(1, amount=8)
        self.act("waivers")
        with (
            self.assertLogs("mega.fantasy", level="WARNING"),
            patch("fantasy.waiver_card.render", side_effect=OSError()),
        ):
            await self.tick()
        self.bot.send_photo.assert_not_called()
        self.assertIn("$8 FAAB", self.bot.send_message.await_args.args[1])
        self.bot.send_photo.side_effect = TelegramBadRequest(
            method=None, message="MEDIA_INVALID"
        )
        self.offer(2, "405", 16)
        self.act("waivers")
        with self.assertLogs("mega.fantasy", level="WARNING"):
            await self.tick()
        self.assertEqual(self.bot.send_message.await_count, 2)
        self.assertIn("Player 405", self.bot.send_message.await_args.args[1])
        self.assertNotIn("waiverPosts", self.s)

    async def test_many_players_restart_resumes_on_next_page(self):
        for i in range(4):
            for j in range(5):
                self.offer(i, str(401 + 4 * (5 * i + j)), amount=j + 1)
        self.act("waivers")
        count = len(self.s["waiverPosts"][0]["pages"])
        self.assertGreater(count, 1)
        await self.tick()
        self.restart()
        self.assertEqual(self.s["waiverPosts"][0]["page"], 1)
        for t in range(count):
            await self.tick(135 + t)
        self.assertNotIn("waiverPosts", self.s)
        photos = self.bot.send_photo.await_args_list
        self.assertEqual(len(photos), count)
        texts = [c.kwargs["caption"] for c in photos]
        for i, text in enumerate(texts, 1):
            self.assertIn(f"{i}/{count}", text)
            self.assertLessEqual(waiver_chat.units(text), 1024)
        self.assertEqual(sum(t.count("Player ") for t in texts), 20)

    async def test_long_single_group_keeps_all_names_and_prices(self):
        members = [
            dict(
                id="401", name="Тест" + str(i) + "🔥" * 22, bid=100 - i, status="budget"
            )
            for i in range(16)
        ]
        room = dict(
            rev=1, name="League", waiverHistory=[dict(kind="run", week=8, rows=members)]
        )
        waiver_chat.enqueue(room, self.db.catalogs[2]["players"], -100777)
        await self.server.waiver_announcer.publish(room["waiverPosts"][0])
        self.bot.send_photo.assert_not_called()
        text = self.bot.send_message.await_args.args[1]
        self.assertLessEqual(waiver_chat.units(text), 4096)
        for member in members:
            self.assertIn(member["name"] + " · $" + str(member["bid"]), text)
