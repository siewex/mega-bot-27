"""Regression cases for correcting an in-progress draft and drafting by need."""

import tempfile
import unittest
from collections import Counter
from copy import deepcopy
from pathlib import Path

from . import draft_chat, draft_clock
from . import engine as g
from .service import Store
from .test_fantasy import fixture
from .test_slow_draft import at


class DraftControls(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "draft.db"
        self.t = at(1, 22, 30)
        self.open_db()
        self.db.catalog(fixture())
        self.db.update_week(2, 6, dict(stamp=self.t, done=0, total=16, scores={}))
        self.code = self.db.change(
            "",
            99,
            True,
            dict(
                action="create", name="Draft Tests", n=2, week=6, end=18, seconds=14400
            ),
            self.t,
        )
        self.act("join", 11, name="Wolves")
        self.act("join", 22, name="Heat")
        self.act("order", fixed=True, order=[0, 1])
        self.act("start")

    def open_db(self):
        self.db = Store(self.path)
        self.db.draft_chat = 0
        self.addCleanup(self.db.db.close)

    @property
    def s(self):
        return self.db.rooms[self.code]

    @property
    def pool(self):
        return self.db.catalogs[2]["players"]

    def act(self, action, uid=99, **extra):
        d = dict(action=action, rev=self.s["rev"])
        d.update(extra)
        return self.db.change(self.code, uid, uid == 99, d, self.t)

    def rejected(self, action, uid=99, **extra):
        before = deepcopy(self.s)
        with self.assertRaises(ValueError):
            self.act(action, uid, **extra)
        self.assertEqual(self.s, before)

    def setup_board(self):
        for pid in ("0", "6", "4", "5", "3", "17"):
            self.act("queue", 22, id=pid)
        for k, p in enumerate(("0", "1", "2", "4", "5", "3")):
            self.act("pick", self.s["members"][g.turn(self.s)]["uid"], at=k, id=p)
        self.t += 932
        self.act("pause")
        self.assertEqual(self.s["left"], 14400 - 932)

    def test_auto_starters_before_flex_and_bench_even_with_queue(self):
        # A queue of multiple QBs and TEs must not bypass starter needs.
        for uid in (11, 22):
            for pid in (
                "0",
                "4",
                "8",
                "12",
                "16",
                "20",
                "3",
                "7",
                "11",
                "15",
                "19",
                "23",
            ):
                self.act("queue", uid, id=pid)
        for p in self.pool.values():
            if p["pos"] == "QB":
                p["adr"] = 1
        pool = deepcopy(self.pool)
        while self.s["stage"] == "draft":
            self.assertEqual(list(self.db.tick(self.s["deadline"])), [self.code])
        self.assertEqual(self.pool, pool)
        for i in range(2):
            pos = [self.pool[x["id"]]["pos"] for x in self.s["picks"] if x["team"] == i]
            self.assertEqual(Counter(pos[:6]), Counter(g.SLOTS[:6]))
            self.assertIn(pos[6], ("RB", "TE", "WR"))
            self.assertEqual(pos[7], "QB")
            self.assertEqual(pos.count("QB"), 2)
            self.assertEqual(len(pos), 12)
        self.assertEqual(len({x["id"] for x in self.s["picks"]}), 24)

    def test_adr_discount_and_legacy_double_qb(self):
        self.setup_board()
        self.assertEqual(g.turn(self.s), 1)
        self.act("forcePick")
        self.assertEqual(self.s["picks"][6]["id"], "6")
        self.assertEqual(g.turn(self.s), 0)
        self.rejected("commissionPick", at=7, team=0, id="8")
        self.act("resume")
        self.rejected("pick", 11, at=7, id="8")
        self.act("queue", 11, id="8")
        self.act("queue", 11, id="21")
        list(self.db.tick(self.s["deadline"]))
        self.assertEqual(self.s["picks"][7]["id"], "21")
        self.assertEqual(self.s["members"][0]["queue"], ["8"])
        self.assertTrue(self.s["picks"][7]["auto"])

    def test_adjusted_adr_favors_depth_without_changing_public_rank(self):
        state = deepcopy(self.s)
        state["members"][0]["roster"] = ["0", "1", "5", "2", "6", "3", "9"]
        pool = {
            pid: dict(self.pool[pid])
            for pid in ("0", "1", "5", "2", "6", "3", "9", "4", "7", "10", "13")
        }
        for rank, pid in enumerate(("4", "7", "13", "10"), 1):
            pool[pid]["adr"] = rank
        # The roster has three RBs and two WRs. The next WR beats a QB, TE and RB.
        state["picks"] = [dict(team=0, id=pid) for pid in state["members"][0]["roster"]]
        self.assertEqual(g.turn(state), 0)
        self.assertEqual(g.auto_pick(state, pool), "10")
        self.assertEqual(pool["4"]["adr"], 1)
        pool["10"]["inactive"] = True
        self.assertEqual(g.auto_pick(state, pool), "7")

    def test_edit_preserves_later_picks_queues_and_clock(self):
        self.setup_board()
        before = deepcopy(self.s)
        self.act("editPick", at=0, expectedId="0", id="6")
        self.assertEqual(before["picks"][1:], self.s["picks"][1:])
        self.assertEqual(self.s["members"][0]["roster"], ["6", "4", "5"])
        self.assertEqual(self.s["members"][1]["queue"], ["0", "17"])
        self.assertEqual(self.s["deadline"], 0)
        self.assertEqual(self.s["left"], before["left"])
        self.assertTrue(self.s["picks"][0]["commissioner"])
        self.assertIn("Player 0", self.s["audit"][0][2])
        self.assertIn("Player 6", self.s["audit"][0][2])
        self.assertNotIn("repickAt", self.s)
        self.assertNotIn("savedTurn", self.s)
        self.act("resume")
        self.assertEqual(draft_clock.remaining(self.s, self.t), before["left"])

    def test_limits_permissions_stale_requests_and_duplicate_are_atomic(self):
        self.setup_board()
        self.pool["13"]["inactive"] = True
        for pid in ("8", "1", "13", "5", "99999", None):
            self.rejected("editPick", at=4, expectedId="5", id=pid)
        for a in ("editPick", "reopenPick", "rewind", "commissionPick"):
            args = (
                dict(at=4, expectedId="5", id="6")
                if a != "commissionPick"
                else dict(at=6, team=1, id="6")
            )
            self.rejected(a, 11, **args)
            self.rejected(a, rev=self.s["rev"] - 1, **args)
        self.rejected("rewind", at=0, expectedId="7")
        self.rejected("commissionPick", team=0, at=6, id="6")
        self.rejected("commissionPick", team=1, at=3, id="6")
        self.act("resume")
        for a in (
            "editPick",
            "reopenPick",
            "rewind",
            "commissionPick",
            "forcePick",
            "undo",
        ):
            self.rejected(
                a, at=6 if a == "commissionPick" else 0, team=1, expectedId="0", id="6"
            )

    def test_return_one_pick_restart_and_player_replay_across_night(self):
        self.setup_board()
        before = deepcopy(self.s)
        self.act("reopenPick", at=0, expectedId="0")
        self.assertIsNone(self.s["picks"][0]["id"])
        self.assertEqual(g.turn(self.s), 0)
        self.assertNotIn("savedTurn", self.db.view(11, False, self.code)["room"])
        self.assertEqual(self.s["left"], 14400)
        self.rejected("undo")
        self.rejected("rewind", at=1, expectedId="1")
        self.db.db.close()
        self.open_db()
        self.assertEqual(g.pick_index(self.s), 0)
        self.act("resume")
        self.rejected("pick", 22, at=0, id="6")
        self.rejected("pick", 11, at=6, id="6")
        self.t = at(2, 4, 0)
        self.rejected("pick", 11, at=0, id="6")
        self.t = at(2, 9, 10)
        self.act("pick", 11, at=0, id="6")
        self.assertEqual(g.turn(self.s), 1)
        self.assertEqual(g.pick_index(self.s), 6)
        self.assertEqual(self.s["deadline"], self.t + before["left"])
        self.assertEqual(self.s["picks"][1:], before["picks"][1:])
        self.assertEqual(self.s["members"][0]["roster"], ["6", "4", "5"])
        self.assertNotIn("savedTurn", self.s)

    def test_timeout_on_replay_and_original_clock(self):
        self.setup_board()
        before = deepcopy(self.s)
        self.act("reopenPick", at=0, expectedId="0")
        self.act("resume")
        self.t = self.s["deadline"]
        self.assertEqual(list(self.db.tick(self.t)), [self.code])
        self.assertTrue(self.s["picks"][0]["auto"])
        self.assertNotEqual(self.pool[self.s["picks"][0]["id"]]["pos"], "QB")
        self.assertEqual(self.s["picks"][1:], before["picks"][1:])
        self.assertEqual(draft_clock.remaining(self.s, self.t), before["left"])

    def test_commissioner_replay_and_rewind_with_queue_restoration(self):
        self.setup_board()
        before = deepcopy(self.s)
        self.act("reopenPick", at=0, expectedId="0")
        self.act("commissionPick", team=0, at=0, id="6")
        self.assertEqual(self.s["left"], before["left"])
        self.assertEqual(self.s["deadline"], 0)
        self.assertTrue(self.s["picks"][0]["commissioner"])
        self.act("rewind", at=3, expectedId="4")
        self.assertEqual(len(self.s["picks"]), 3)
        self.assertEqual(self.s["members"][0]["roster"], ["6"])
        self.assertEqual(self.s["members"][1]["roster"], ["1", "2"])
        self.assertEqual(self.s["members"][1]["queue"], ["0", "4", "5", "3", "17"])
        self.assertEqual(g.turn(self.s), 0)
        self.assertEqual(self.s["left"], 14400)
        self.act("commissionPick", team=0, at=3, id="7")
        self.assertTrue(self.s["picks"][-1]["commissioner"])
        self.assertEqual(self.s["deadline"], 0)

    def test_commissioner_final_pick_finishes_once(self):
        while len(self.s["picks"]) < 23:
            self.t = self.s["deadline"]
            list(self.db.tick(self.t))
        self.act("pause")
        self.act("commissionPick", team=0, at=23, id=g.auto_pick(self.s, self.pool))
        self.assertEqual(self.s["stage"], "season")
        self.assertEqual(self.s["deadline"], 0)
        self.rejected("rewind", at=23, expectedId=self.s["picks"][-1]["id"])

    def test_group_only_reports_changed_slot_then_correct_turn(self):
        self.setup_board()
        self.db.draft_chat = -100123
        self.act("editPick", at=0, expectedId="0", id="6")

        def text():
            return draft_chat.message(self.s, self.pool, self.db.username, self.t)[0]

        self.assertIn("Player 6", text())
        self.assertIn("Замена", text())
        self.assertNotIn("Player 5", text())
        self.assertNotIn("tg://", text())
        self.act("reopenPick", at=0, expectedId="6")
        self.assertIn("возвращён", text())
        self.act("resume")
        self.assertIn("tg://user?id=11", text())
        self.assertIn("выбери заново", text())
        self.act("pick", 11, at=0, id="10")
        self.assertIn("tg://user?id=22", text())
        self.assertIn("Player 10", text())
        self.assertNotIn("Player 3", text())
