import json
import unittest
from unittest.mock import AsyncMock, patch

from . import analytics, report, test_fantasy
from . import engine as game
from .service import Server, Store


class Season(unittest.TestCase):
    def setUp(self):
        self.db = Store(":memory:")
        self.addCleanup(self.db.db.close)
        self.cat = test_fantasy.fixture()
        self.pool = self.cat["players"]
        self.db.catalog(self.cat)
        self.code = "OK"
        s = game.create(dict(name="MEGA", n=6, week=14, end=18), self.cat)
        for i in range(6):
            game.action(
                s, i, False, dict(action="join", name=f"Team {i}"), self.pool, {}, 0
            )
        s["stage"] = "draft"
        for _ in range(72):
            game.pick(s, self.pool, 0)
        self.db.put(self.code, s)
        self.ready()

    @property
    def s(self):
        return self.db.rooms[self.code]

    def ready(self):
        self.db.update_week(
            2, self.s["week"], dict(done=0, total=16, stamp=100, scores={})
        )

    def act(self, a, uid=0, **params):
        self.db.change(
            self.code,
            uid,
            uid == 99,
            dict(action=a, week=self.s["week"], rev=self.s["rev"], **params),
            100,
        )

    def finish(self, scores):
        self.db.update_week(
            2, self.s["week"], dict(done=16, total=16, stamp=100, scores=scores)
        )
        self.act("close", 99)
        if self.s["stage"] != "done":
            self.ready()

    def test_blind_bidding_and_limits(self):
        for i, bid in enumerate([20, 34, 41]):
            self.act(
                "claim", i, id="401", old=self.s["members"][i]["roster"][1], bid=bid
            )
        stranger = self.db.view(3, False, self.code)["room"]
        self.assertFalse(stranger["bids"])
        self.assertNotIn("bids", stranger["members"][2])
        self.assertEqual(self.db.view(2, False, self.code)["room"]["bids"][0][2], 41)
        self.act("waivers", 99)
        self.assertIn("401", self.s["members"][2]["roster"])
        self.assertEqual(self.s["members"][2]["budget"], 59)
        self.assertEqual(
            self.db.view(0, False, self.code)["room"]["members"][0]["budget"], 100
        )
        for invalid in [60, -1, True, 1.4, "3"]:
            with self.assertRaises(ValueError):
                self.act("claim", 2, id="405", old="401", bid=invalid)

    def test_budget_not_overspent(self):
        a, b = self.s["members"][0]["roster"][1:3]
        self.act("claim", id="401", old=a, bid=51)
        self.act("claim", id="405", old=b, bid=55)
        self.act("waivers", 99)
        self.assertEqual(self.s["members"][0]["budget"], 45)
        self.assertNotIn("401", self.s["members"][0]["roster"])

    def test_block_counter_unequal_refill(self):
        a, b = self.s["members"][:2]
        x, y = a["roster"][1], b["roster"][1]
        self.act("block", id=x, note="WR")
        self.act("offer", team=1, give=[x], get=[y])
        k = self.s["trades"][0]["key"]
        send = [x, a["roster"][-1]]
        drop = b["roster"][-1]
        self.act("offer", 1, team=0, give=[y], get=send, drop=drop, counter=k)
        with self.assertRaises(ValueError):
            self.act("accept", 1, key=k)
        self.act("accept", key=self.s["trades"][0]["key"])
        a, b = self.s["members"][:2]
        self.assertEqual((len(a["roster"]), len(b["roster"])), (11, 12))
        self.assertNotIn(drop, b["roster"])
        self.assertFalse(a["block"])
        self.act("claim", id="402", old=None, bid=0)
        self.act("waivers", 99)
        self.assertEqual(len(self.s["members"][0]["roster"]), 12)

    def test_two_by_two_no_duplicate_ids(self):
        a, b = [t["roster"] for t in self.s["members"][:2]]
        with self.assertRaises(ValueError):
            self.act("offer", team=1, give=[a[0], a[0]], get=b[:2])
        self.act("offer", team=1, give=a[:2], get=b[:2])
        self.act("accept", 1, key=self.s["trades"][0]["key"])
        self.assertEqual(len({p for t in self.s["members"] for p in t["roster"]}), 72)

    def test_maximum_and_seed_tiebreak(self):
        t = self.s["members"][0]
        self.finish({t["roster"][7]: 4210})
        x = self.s["results"][0]
        self.assertEqual((x["points"][0], x["maximum"][0]), (0, 4210))
        self.assertEqual(x["lineups"][0], t["roster"][:7])
        self.assertIn("awards", x)
        self.assertTrue(report.card("MEGA", x).startswith(b"\x89PNG"))
        for _ in range(2):
            self.finish({"0": 0})
        self.assertEqual(game.pairs(self.s), [[0, 3], [1, 2]])
        with self.assertRaises(ValueError):
            self.act("block", 4, id=self.s["members"][4]["roster"][0])
        self.finish({"0": 0})
        self.assertEqual(game.pairs(self.s), [[0, 1]])
        self.finish({"0": 0})
        self.assertEqual(self.s["champion"], 0)
        self.assertEqual([x["d"] for x in game.table(self.s)], [3] * 6)
        history = self.db.history(self.s)
        self.assertTrue(history["champions"] and history["meetings"])
        self.assertNotIn('"uid"', json.dumps(history))
        self.db.catalog(dict(self.cat, season=3))
        new = self.db.change(
            "",
            99,
            True,
            dict(
                action="create", n=6, week=5, end=18, name="New", previousRoom=self.code
            ),
            100,
        )
        self.assertEqual(
            self.db.history(self.db.rooms[new])["champions"], history["champions"]
        )
        self.assertNotIn("predecessor", self.db.view(99, True, new)["room"])

    def test_closed_week_not_blocked_by_position_change(self):
        first = self.s["members"][0]["roster"][0]
        self.pool[first]["pos"] = "TE"
        self.finish({first: 100})
        last = self.s["results"][-1]
        self.assertEqual(last["points"][0], 100)
        self.assertIsNone(last["maximum"][0])
        self.assertIsNotNone(last["maximum"][1])
        self.assertEqual(last["winners"], [0, None, None])

    def test_late_week_close_remains_locked(self):
        self.db.update_week(2, 15, dict(done=1, total=16, stamp=100, scores={"0": 500}))
        self.finish({"0": 100})
        self.assertTrue(self.s["locked"])
        self.assertEqual(self.s["week"], 15)

    def test_legacy_claim_is_private_and_free(self):
        t = self.s["members"][1]
        t["claim"] = ["401", t["roster"][1]]
        self.assertEqual(
            self.db.view(1, False, self.code)["room"]["bids"], [[*t["claim"], 0]]
        )
        self.assertFalse(self.db.view(2, False, self.code)["room"]["bids"])
        self.act("waivers", 99)
        self.assertIn("401", self.s["members"][1]["roster"])
        self.assertEqual(self.s["members"][1]["budget"], 100)

    def test_forecast_when_one_side_already_played(self):
        first, second = self.s["members"][:2]
        for team, roster in [("MIA", first), ("DAL", second)]:
            for pid in roster["roster"]:
                self.pool[pid]["team"] = team
        info = analytics.scout(self.pool, [], 2, {"MIA": "vs KC", "DAL": "vs NYJ"})
        match = analytics.outlook(
            self.s,
            {"finished": ["MIA"], "scores": {first["roster"][0]: 1100}},
            info,
            [[0, 1]],
            self.pool,
        )
        self.assertEqual(match[0]["points"], 1100)
        self.assertEqual(match[0]["variance"], 0)
        self.assertEqual(match[0]["chance"] + match[1]["chance"], 100)

    def test_watch_and_cache(self):
        self.db.toggle(1, "22", 2)
        view = self.db.view(1, False, self.code)
        self.assertEqual(view["watch"], ["22"])
        self.assertEqual(self.db.view(2, False, self.code)["watch"], [])
        self.assertNotIn(
            "scout",
            self.db.view(1, False, self.code, forecast_id=view["scout"]["version"]),
        )
        self.db.toggle(1, "22", 2)
        self.assertFalse(self.db.favorites(1))

    def test_forecast(self):
        self.pool["1"]["team"] = "MIA"
        self.pool["5"]["team"] = "LV"
        self.pool["9"].update(team="NYJ", injury=1)
        schedule = {"MIA": "vs KC", "KC": "@ MIA", "NYJ": "vs DET"}
        sample = dict(
            opponents={"DAL": "vs KC", "NYJ": "@ SF"},
            offense={"DAL": {"RB": 1200}, "NYJ": {"RB": 2300}},
            scores={"1": 1800},
        )
        x = analytics.scout(self.pool, [sample], 4, schedule)
        self.assertEqual(x["ranks"]["RB"]["KC"]["rank"], 1)
        self.assertEqual(x["estimates"]["1"][2], [1800])
        self.assertEqual(x["estimates"]["5"][3], "bye")
        self.assertEqual(x["estimates"]["9"][0], 0)


class Publications(unittest.IsolatedAsyncioTestCase):
    async def test_no_accidental_publication(self):
        bot = AsyncMock()
        server = Server(None, None, bot)
        with patch.dict("os.environ", {"FANTASY_CHAT_ID": ""}):
            await server.publish({}, "close")
        bot.send_photo.assert_not_awaited()
        with patch.dict("os.environ", {"FANTASY_CHAT_ID": "-12345"}):
            await server.publish(
                {
                    "name": "MEGA",
                    "results": [{"week": 2, "awards": [["Best", "Team", "116"]]}],
                },
                "close",
            )
        bot.send_photo.assert_awaited_once()
