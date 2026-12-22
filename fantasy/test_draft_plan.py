import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from . import engine as game
from .service import Server, Store
from .test_fantasy import fixture


class Plan(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "league.sqlite3"
        self.t = 1800000000
        self.open_db()
        self.db.catalog(fixture())
        self.code = self.db.change(
            "",
            99,
            True,
            dict(action="create", name="MEGA", week=6, end=18, n=8),
            self.t,
        )
        self.db.update_week(
            2,
            6,
            dict(stamp=self.t, done=0, total=16, opponents={"KC": "vs MIA"}, scores={}),
        )
        for i in range(5):
            self.act("join", i, name=f"Club {i}")

    def open_db(self):
        self.db = Store(self.path)
        self.addCleanup(self.db.db.close)
        self.server = Server(self.db, None, None)
        self.server.notify = Mock()
        self.server.lobby_notice = Mock()

    @property
    def s(self):
        return self.db.rooms[self.code]

    def act(self, a, uid=99, **extra):
        return self.db.change(
            self.code,
            uid,
            uid == 99,
            dict(action=a, week=self.s["week"], rev=self.s["rev"], **extra),
            self.t,
        )

    def plan(self, delay=60, fill=True, minimum=5):
        self.act(
            "plan",
            draftAt=self.t + delay if delay else 0,
            fillBot=fill,
            minHumans=minimum,
        )

    def draft_to_end(self):
        for _ in range(self.s["n"] * 12):
            if self.s["stage"] == "season":
                break
            self.assertFalse(self.s["members"][game.turn(self.s)].get("bot"))
            self.assertEqual(list(self.db.tick(self.s["deadline"])), [self.code])
        self.assertEqual(self.s["stage"], "season")
        self.assertEqual(len(set(x["id"] for x in self.s["picks"])), 12 * self.s["n"])

    def test_scheduled_odd_restart_and_team(self):
        self.plan()
        self.server.scheduled_drafts(self.t + 10)
        self.server.scheduled_drafts(self.t + 11)
        self.server.lobby_notice.assert_called_once()
        self.assertEqual(self.s["stage"], "lobby")
        self.db.db.close()
        self.open_db()
        with patch("fantasy.engine.secrets.SystemRandom.shuffle", lambda *a: None):
            self.server.scheduled_drafts(self.t + 60)
            self.server.scheduled_drafts(self.t + 61)
        self.server.notify.assert_called_once_with(self.code)
        self.assertEqual(self.s["stage"], "draft")
        self.assertEqual(self.s["n"], 6)
        self.assertEqual(self.s["deadline"], self.t + 120)
        self.assertTrue(self.s["members"][5]["bot"])
        self.assertEqual(self.s["draftAt"], 0)
        self.draft_to_end()
        self.assertEqual(self.s["botWeek"], 6)
        self.assertEqual([x["team"] for x in self.s["picks"][5:7]], [5, 5])
        self.assertEqual(len(self.s["members"][5]["roster"]), 12)
        response = self.db.view(0, False, self.code)["room"]
        self.assertTrue(response["members"][5]["bot"])
        self.assertNotIn('"uid"', json.dumps(response))
        with self.assertRaisesRegex(ValueError, "обменах"):
            self.act(
                "offer",
                0,
                team=5,
                give=self.s["members"][0]["roster"][0],
                get=self.s["members"][5]["roster"][0],
            )
        self.db.update_week(
            2, 6, dict(stamp=self.t, done=16, total=16, scores={"1": 100})
        )
        self.act("close")
        self.db.update_week(
            2,
            7,
            dict(stamp=self.t, done=0, total=16, scores={}, opponents={"KC": "vs BUF"}),
        )
        self.assertEqual(self.s["botWeek"], 7)
        self.assertTrue(self.db.history(self.s)["meetings"])

    def test_bot_is_first_and_next_human_receives_full_clock(self):
        self.plan(0)
        with patch(
            "fantasy.engine.secrets.SystemRandom.shuffle",
            lambda self, seq: seq.reverse(),
        ):
            self.act("start")
        self.assertEqual(self.s["picks"], [dict(team=0, auto=True, id="0")])
        self.assertEqual(self.s["deadline"], self.t + 60)
        self.assertEqual(game.turn(self.s), 1)

    def test_even_number_gives_no_cpu(self):
        self.plan()
        self.act("join", 5, name="Club 5")
        self.server.scheduled_drafts(self.t + 60)
        self.assertEqual(self.s["n"], 6)
        self.assertFalse(any(t.get("bot") for t in self.s["members"]))

    def test_hold_until_required_count_and_odd_without_bot(self):
        self.plan(fill=False, minimum=4)
        self.server.scheduled_drafts(self.t + 60)
        self.assertEqual(self.s["stage"], "lobby")
        self.assertIn("Ждём", self.s["draftIssue"])
        self.act("join", 5, name="Club 5")
        self.server.scheduled_drafts(self.t + 61)
        self.assertEqual(self.s["stage"], "draft")

    def test_cancel_or_reschedule(self):
        self.plan()
        self.plan(100)
        self.server.scheduled_drafts(self.t + 60)
        self.assertEqual(self.s["stage"], "lobby")
        self.plan(0)
        self.server.scheduled_drafts(self.t + 105)
        self.assertEqual(self.s["stage"], "lobby")
        self.act("start")
        with self.assertRaises(ValueError):
            self.plan()

    def test_permissions_and_validation(self):
        with self.assertRaises(ValueError):
            self.act("plan", 0, draftAt=self.t + 100, fillBot=True, minHumans=5)
        for args in [
            (-1, True, 5),
            (100, True, 9),
            (100, False, 3),
            (50, 1, 5),
            (100, True, 0),
        ]:
            with self.assertRaises(ValueError):
                self.plan(*args)
        with self.assertRaises(ValueError):
            self.act("start")

    def test_stale_data_and_started_games(self):
        self.plan(500)
        self.server.scheduled_drafts(self.t + 500)
        self.assertTrue(self.server.wakeup.is_set())
        self.assertEqual(self.s["stage"], "lobby")
        self.db.update_week(
            2, 6, dict(stamp=self.t + 500, done=1, total=16, scores={"1": 100})
        )
        self.server.scheduled_drafts(self.t + 501)
        self.assertEqual(self.s["stage"], "lobby")
        self.assertIn("уже началась", self.s["draftIssue"])

    def test_start_uses_projections_not_actual_results(self):
        ids = ["0", "1", "5", "2", "6", "3", "7", "4", "9", "10", "11", "14"]
        cpu = dict(roster=ids[:])
        estimates = {i: [int(i) * 100, None, [], "ok"] for i in ids}
        estimates["4"][3] = "bye"
        estimates["14"][3] = "out"
        game.bot_lineup(cpu, self.db.current()["players"], dict(estimates=estimates))
        self.assertEqual(cpu["roster"][0], "0")
        self.assertIn("9", cpu["roster"][:7])
        self.assertNotIn("14", cpu["roster"][:7])
        self.assertEqual(sorted(cpu["roster"]), sorted(ids))
