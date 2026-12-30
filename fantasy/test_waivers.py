"""FAAB history, access rules and upgrade from the previous transaction log."""

import tempfile
import unittest
from pathlib import Path

from . import engine as game
from .service import Store
from .test_fantasy import fixture


class WaiverFixture:
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "league.sqlite3"
        self.open_db()
        cat = fixture()
        self.db.catalog(cat)
        state = game.create(dict(name="MEGA", n=4, week=8, end=18), cat)
        for i in range(4):
            game.action(
                state,
                11 + i,
                False,
                dict(action="join", name=f"Team {i}"),
                cat["players"],
                {},
                0,
            )
        state.update(stage="draft", deadline=1)
        for _ in range(48):
            game.pick(state, cat["players"], 0)
        self.db.put("AB", state)
        self.db.update_week(2, 8, dict(done=0, total=16, stamp=100, scores={}))

    def open_db(self):
        self.db = Store(self.path)
        self.addCleanup(self.db.db.close)

    @property
    def s(self):
        return self.db.rooms["AB"]

    def act(self, action, uid=99, **extra):
        d = dict(week=self.s["week"], rev=self.s["rev"], action=action)
        d.update(extra)
        self.db.change("AB", uid, uid == 99, d, 123)

    def offer(self, i, pid="401", amount=0, slot=1):
        self.act(
            "claim",
            11 + i,
            id=pid,
            bid=amount,
            old=self.s["members"][i]["roster"][slot],
        )

    def report(self, uid=99):
        return self.db.waiver_report("AB", uid, uid == 99)


class WaiverTest(WaiverFixture, unittest.TestCase):
    def test_only_admin_sees_all_bids_before_and_after(self):
        self.offer(0, amount=37)
        self.offer(1, amount=42)
        self.offer(2, amount=42)
        self.assertEqual([x["team"] for x in self.report()["active"]], [2, 1, 0])
        self.assertEqual([x["bid"] for x in self.report(11)["active"]], [37])
        self.assertEqual(self.report(14)["active"], [])
        with self.assertRaises(ValueError):
            self.report(50)
        with self.assertRaises(ValueError):
            self.act("waivers", 11)
        self.act("waivers")
        report = self.report()
        rows = report["batches"][0]["rows"]
        self.assertFalse(report["active"])
        self.assertEqual([x["status"] for x in rows], ["won", "tie", "outbid"])
        self.assertEqual(rows[0]["team"], 2)
        self.assertEqual((rows[0]["budget"], rows[0]["left"]), (100, 58))
        self.assertEqual(rows[1]["left"], 100)
        self.assertEqual((rows[0]["priority"], rows[1]["priority"]), (2, 3))
        self.assertEqual(
            [x["team"] for x in self.report(11)["batches"][0]["rows"]], [2, 0]
        )
        visible = self.report(14)["batches"][0]["rows"]
        self.assertEqual([x["team"] for x in visible], [2])
        self.assertNotIn("budget", visible[0])
        self.assertNotIn("waiverHistory", self.db.view(11, False, "AB")["room"])
        self.assertFalse(report["legacy"])
        self.assertIn("списано $42", self.s["audit"][0][2])
        self.db.db.close()
        self.open_db()
        self.assertEqual(report, self.report())

    def test_priority_rotates_within_batch_and_free_pick(self):
        self.offer(3, amount=20)
        self.offer(3, "405", 12, 2)
        self.offer(2, "405", 12, 1)
        self.offer(0, "409", 0)
        self.act("waivers")
        rows = self.report()["batches"][0]["rows"]
        self.assertEqual(
            [(x["team"], x["status"]) for x in rows],
            [(3, "won"), (2, "won"), (3, "tie"), (0, "won")],
        )
        self.assertEqual(rows[1]["priority"], 1)
        self.assertEqual(rows[3]["left"], 100)
        self.assertEqual(self.s["members"][3]["budget"], 80)

    def test_budget_and_repeat_drop(self):
        self.offer(1, amount=80)
        self.offer(1, "405", 50, 2)
        self.offer(1, "409", 15, 1)
        self.offer(0, "405", 1)
        self.act("waivers")
        rows = self.report()["batches"][0]["rows"]
        self.assertEqual(
            [x["status"] for x in rows], ["won", "budget", "dropped", "won"]
        )
        self.assertEqual(rows[1]["budget"], 20)
        self.assertEqual(rows[2]["left"], 20)
        self.assertEqual(self.s["members"][0]["budget"], 99)

    def test_old_log_and_multiple_runs_same_week(self):
        old = "Нед. 7 · Old team • + Test / − Other · $10"
        self.s["log"] = [old, "Нед. 6 · Team 0 отдаёт A ⇄ Team 3 отдаёт B"]
        self.assertEqual(self.report()["legacy"], [old])
        self.offer(1, amount=90)
        self.offer(1, amount=12)
        self.act("waivers")
        self.offer(2, "405", 3)
        self.act("waivers")
        self.s["members"][1]["name"] = "New team name"
        report = self.report()
        self.assertEqual(report["legacy"], [old])
        self.assertEqual([b["week"] for b in report["batches"]], [8, 8])
        self.assertEqual([b["rows"][0]["bid"] for b in report["batches"]], [3, 12])
        self.assertEqual(report["batches"][1]["rows"][0]["name"], "Team 1")
        with self.assertRaises(ValueError):
            self.act("waivers")
        self.assertEqual(report, self.report())

    def test_revision_and_cancelled_bids(self):
        self.offer(1, amount=61)
        old = self.s["rev"]
        self.offer(2, amount=1)
        with self.assertRaises(ValueError):
            self.act("waivers", rev=old)
        self.act("cancel", 12, id="401")
        self.assertEqual([x["team"] for x in self.report()["active"]], [2])
        self.db.update_week(2, 8, dict(done=1, total=16, stamp=200, scores={"4": 200}))
        result = self.report()
        self.assertFalse(result["active"])
        self.assertEqual(result["batches"][0]["rows"][0]["status"], "locked")
        self.assertEqual(self.report(12)["batches"], [])
        self.assertEqual(self.s["members"][2]["budget"], 100)

    def test_trade_only_cancels_bids_of_two_participants(self):
        for i in range(3):
            self.offer(i, amount=10)
        a, b = self.s["members"][:2]
        self.act("offer", 11, team=1, give=[a["roster"][1]], get=[b["roster"][1]])
        self.act("accept", 12, key=self.s["trades"][0]["key"])
        report = self.report()
        self.assertEqual([x["team"] for x in report["active"]], [2])
        self.assertEqual(
            [x["status"] for x in report["batches"][0]["rows"]], ["trade", "trade"]
        )
        self.assertEqual(self.report(13)["batches"], [])
        self.assertEqual(report["legacy"], [])

    def test_inactive_player_and_reduced_budget(self):
        self.offer(2, amount=80)
        self.act("balance", team=2, amount=50, reason="FAAB correction")
        self.offer(3, "405", 65)
        self.db.catalogs[2]["players"]["405"]["inactive"] = True
        self.act("waivers")
        rows = self.report()["batches"][0]["rows"]
        self.assertEqual([x["status"] for x in rows], ["budget", "invalid"])
        self.assertEqual(rows[1]["reason"], "Игрок недоступен")
        self.assertEqual(self.s["members"][2]["budget"], 50)
        self.assertEqual(self.s["members"][3]["budget"], 100)
