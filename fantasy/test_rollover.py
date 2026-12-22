import asyncio
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from discord_relay import RecapRelayClient

from . import engine as game
from . import rollover
from .service import Server, Store, now
from .test_fantasy import fixture


def export(count=16):
    teams = [f"T{i}" for i in range(count * 2)]
    return dict(
        stamp=now(),
        total=count,
        done=count,
        scores={"0": 100, "1": 2150},
        finished=teams,
        opponents={t: "vs " + teams[i ^ 1] for i, t in enumerate(teams)},
        offense={t: dict(QB=100, RB=500, WR=1200, TE=100) for t in teams},
    )


class Advance(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "test.sqlite3"
        self.settings = SimpleNamespace(recap_season="2")
        self.cat = fixture()
        self.cat.update(current=16, stamp=now())
        self.cat["players"]["0"]["depth"] = 1
        self.live = dict(season=1, stage=1, week=15)
        self.weeks = {16: export()}
        self.enterContext(
            patch.dict(
                "os.environ", {"FANTASY_AUTO_ADVANCE": "1", "FANTASY_CHAT_ID": ""}
            )
        )
        self.setup_server()
        self.db.catalog(self.cat)
        self.league("A")

    def setup_server(self):
        self.db = Store(self.path)
        self.addCleanup(self.db.db.close)
        self.server = Server(self.db, self.settings, AsyncMock())
        self.server.feed = AsyncMock()
        self.server.feed.get.return_value = self.live
        self.server.feed.week.side_effect = lambda season, w: self.weeks.get(
            w, dict(total=16, done=0, stamp=now(), scores={})
        )
        self.server.publish = AsyncMock()
        self.server.warm = AsyncMock()
        self.server.notify = Mock()

    def league(self, code, stage="season"):
        s = game.create(dict(name="Test " + code, n=4, week=16, end=18), self.cat)
        for i in range(4):
            game.action(
                s,
                i,
                False,
                dict(action="join", name="Club " + str(i)),
                self.cat["players"],
                {},
                0,
            )
        if stage != "lobby":
            s.update(stage="draft", deadline=1)
        if stage == "season":
            for _ in range(48):
                game.pick(s, self.cat["players"], 0)
        self.db.put(code, s)

    async def sync(self):
        await self.server.sync()
        while self.server.tasks:
            await asyncio.gather(*list(self.server.tasks))
            await asyncio.sleep(0)

    @property
    def s(self):
        return self.db.rooms["A"]

    async def test_real_discord_event_and_duplicate(self):
        callback = AsyncMock()
        client = RecapRelayClient(123, 456, callback, on_advance=self.server.on_advance)
        self.addAsyncCleanup(client.close)
        data = dict(
            channel_id="123",
            author={"id": "456"},
            embeds=[dict(title="Week advanced → Week 17")],
        )
        await client.on_socket_raw_receive(dict(t="MESSAGE_CREATE", d=data))
        self.assertTrue(self.server.wakeup.is_set())
        await self.sync()
        self.assertEqual(self.s["week"], 17)
        self.assertFalse(self.s["locked"])
        self.assertEqual(len(game.pairs(self.s)), 2)
        await client.on_socket_raw_receive(dict(t="MESSAGE_UPDATE", d=data))
        await self.sync()
        self.server.notify.assert_called_once_with("A")
        self.server.publish.assert_awaited_once()
        self.assertEqual(len(self.s["results"]), 1)
        self.assertEqual(callback.await_count, 2)

    async def test_advance_waits_for_export_and_survives_restart(self):
        self.server.on_advance("Week advanced → Week 17", True)
        self.weeks[16]["done"] = 15
        await self.sync()
        self.assertTrue(self.s["locked"])
        self.assertEqual(self.s["week"], 16)
        self.server.publish.assert_not_awaited()
        self.db.db.close()
        self.setup_server()
        self.weeks[16] = export()
        self.weeks[16]["offense"].pop("T1")
        await self.sync()
        self.assertEqual(self.s["week"], 16)
        self.weeks[16] = export()
        await self.sync()
        self.assertEqual(self.s["week"], 17)
        self.assertNotIn("advanceEvent", self.s)
        self.assertNotIn("advanceTo", self.s)
        self.server.publish.assert_awaited_once()

    async def test_missing_discord_catches_up_to_final_only(self):
        self.live.update(week=17)
        self.weeks.update({17: export(), 18: export()})
        await self.sync()
        self.assertEqual(self.s["week"], 18)
        self.assertTrue(self.s["locked"])
        self.assertEqual(self.s["stage"], "season")
        self.assertEqual(len(game.pairs(self.s)), 1)
        self.live.update(week=18)
        await self.sync()
        self.assertEqual(self.s["stage"], "done")
        self.assertEqual([x["week"] for x in self.s["results"]], [16, 17, 18])
        self.assertIn("champion", self.s)
        self.assertEqual(self.server.publish.await_count, 3)

    async def test_discord_wild_card_closes_final(self):
        self.live.update(week=17)
        self.weeks.update({17: export(), 18: export()})
        await self.sync()
        self.server.on_advance("**Week advanced → Wild Card**", True)
        await self.sync()
        self.assertEqual(self.s["stage"], "done")
        self.assertEqual(self.s["week"], 18)

    async def test_untrusted_or_premature_notice_requires_neon(self):
        for title in (
            "Week advanced → Preseason 1",
            "Week advanced → Week 16",
            "Scores: Week 17",
            "Week advanced → Week 18",
        ):
            self.server.on_advance(title, True)
        self.server.on_advance("Week advanced → Week 17", False)
        await self.sync()
        self.assertFalse(self.s["results"])
        self.settings.recap_season = "1"
        self.server.on_advance("Week advanced → Week 17", True)
        await self.sync()
        self.assertFalse(self.s["results"])
        self.live["week"] = 16
        await self.sync()
        self.assertEqual(self.s["week"], 17)

    async def test_season_guard_and_retry_after_failed_fetch(self):
        self.server.on_advance("Week advanced → Week 17", True)
        self.live.update(season=2, week=16)
        await self.sync()
        self.assertFalse(self.s["results"])
        self.live.update(season=1)
        with (
            patch.object(self.server.feed, "week", side_effect=TimeoutError),
            self.assertLogs("mega.fantasy", level="ERROR"),
        ):
            await self.sync()
        self.assertFalse(self.s["results"])
        await self.sync()
        self.assertEqual(self.s["week"], 17)

    async def test_no_advance_when_merely_finished(self):
        await self.sync()
        self.assertTrue(self.s["locked"])
        self.assertFalse(self.s["results"])
        self.assertEqual(self.server.notify.call_count, 0)

    async def test_next_week_already_in_progress(self):
        self.live.update(week=16)
        self.weeks[17] = dict(export(), done=1)
        await self.sync()
        self.assertEqual(self.s["week"], 17)
        self.assertTrue(self.s["locked"])
        self.assertEqual(self.db.week(self.s)["done"], 1)

    async def test_sleeping_worker_wakes_on_notice(self):
        first = asyncio.Event()
        self.server.warm.side_effect = lambda *args: first.set()
        task = asyncio.create_task(self.server.worker())
        try:
            await asyncio.wait_for(first.wait(), 3)
            self.assertEqual(self.s["week"], 16)
            first.clear()
            self.server.on_advance("Week advanced → Week 17", True)
            await asyncio.wait_for(first.wait(), 3)
            self.assertEqual(self.s["week"], 17)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)

    async def test_multiple_leagues_ignore_draft_and_lobby(self):
        self.league("B")
        self.league("C", "draft")
        self.league("D", "lobby")
        self.live.update(week=16)
        await self.sync()
        self.assertEqual([r["week"] for r in self.db.rooms.values()], [17, 17, 16, 16])
        self.assertEqual(self.server.publish.await_count, 2)

    async def test_disable_and_manual_close(self):
        self.server.auto = False
        self.live.update(week=16)
        self.server.on_advance("Week advanced → Week 17", True)
        await self.sync()
        self.assertEqual(self.s["week"], 16)
        self.db.change(
            "A", 1, True, dict(action="close", week=16, rev=self.s["rev"]), now()
        )
        self.assertEqual(self.s["week"], 17)

    async def test_shrinking_schedule_does_not_close(self):
        await self.sync()
        self.live.update(week=16)
        self.weeks[16] = export(14)
        await self.sync()
        self.assertEqual(self.s["week"], 16)
        self.weeks[16] = export()
        await self.sync()
        self.assertEqual(self.s["week"], 17)

    def test_byes_and_invalid_data(self):
        self.assertIsNone(rollover.ready(export(13)))
        for partial in (
            dict(scores={}),
            dict(done=15),
            dict(finished=[]),
            dict(opponents={}),
            dict(offense={}),
        ):
            self.assertTrue(rollover.ready(dict(export(), **partial)))
        self.assertIsNone(rollover.position(dict(season=1, stage=0, week=3)))
        self.assertEqual(rollover.position(dict(season=1, stage=2, week=0)), (2, 19))
        self.assertEqual(rollover.notice("Week advanced → Playoffs Week 19"), 19)
