import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer

from . import commission, playoffs
from . import engine as game
from .service import Server, Store, make_app, now
from .test_fantasy import fixture, signed


class Commissioner(unittest.TestCase):
    def setUp(self):
        self.db = Store(":memory:")
        self.addCleanup(self.db.db.close)
        self.db.catalog(fixture())
        self.t = 20000
        self.code = self.db.change(
            "",
            99,
            True,
            dict(action="create", name="Eight teams", n=8, week=14, end=18),
            self.t,
        )
        self.fresh()
        for i in range(8):
            self.act("join", i, name=f"Club {i}")

    @property
    def s(self):
        return self.db.rooms[self.code]

    def fresh(self, done=0, scores=None):
        self.db.update_week(
            2,
            self.s["week"],
            dict(total=16, done=done, stamp=self.t, scores=scores or {}),
        )

    def act(self, a, u=99, **extra):
        return self.db.change(
            self.code,
            u,
            u == 99,
            dict(action=a, rev=self.s["rev"], week=self.s["week"], **extra),
            self.t,
        )

    def rules(self, size=4, start=14):
        self.act(
            "format",
            n=8,
            start=start,
            end=18,
            minHumans=8,
            fillBot=False,
            playoffTeams=size,
            faab=250,
        )

    def draft(self, size=4):
        self.rules(size)
        self.act("order", fixed=True, order=list(range(8)))
        self.act("start")
        for _ in range(96):
            self.t += 60
            list(self.db.tick(self.t))
        self.fresh()

    def finish(self, values=None):
        scores = {
            team["roster"][0]: 100 * (values or [0] * 8)[i]
            for i, team in enumerate(self.s["members"])
        }
        self.fresh(16, scores)
        self.act("close")
        if self.s["stage"] != "done":
            self.fresh()

    def test_actor_permissions_private_audit(self):
        for a in commission.ACTIONS:
            with self.assertRaisesRegex(ValueError, "комисс"):
                self.act(a, 0)
        self.act("leagueName", name="East")
        self.act("renameTeam", team=0, name="New Club")
        self.assertEqual(self.s["members"][0]["name"], "New Club")
        self.assertEqual(self.s["name"], "East")
        self.assertNotIn("audit", self.db.view(0, False, self.code)["room"])
        self.assertIn(
            "New Club", self.db.view(99, True, self.code)["room"]["audit"][0][2]
        )
        self.assertNotIn('"uid"', json.dumps(self.db.view(99, True, self.code)))

    def test_format_rollback(self):
        with self.assertRaises(ValueError):
            self.rules(6, 16)
        with self.assertRaises(ValueError):
            self.rules(7)
        self.assertNotIn("faab", self.s)
        self.rules(8)
        self.assertTrue(all(m["budget"] == 250 for m in self.s["members"]))
        self.act("remove", team=6)
        self.act("access", enabled=False)
        with self.assertRaises(ValueError):
            self.act("join", 10, name="New Club")
        self.act("access", enabled=True)
        self.act("join", 10, name="New Club")
        self.assertEqual(self.s["members"][-1]["budget"], 250)
        with self.assertRaises(ValueError):
            self.act("order", fixed=True, order=[0] * 8)
        self.act("order", fixed=True, order=list(reversed(range(8))))
        self.act("start")
        self.assertEqual(self.s["members"][0]["uid"], 10)
        with self.assertRaises(ValueError):
            self.rules()

    def test_draft_checkin_is_personal_and_optional(self):
        rev = self.s["rev"]
        self.act("ready", 0, ready=True, draftAt=0, team=1)
        self.act("ready", 1, ready=True, draftAt=0)
        self.act("ready", 1, ready=False, draftAt=0)
        self.assertEqual(self.s["rev"], rev)
        users = self.db.view(2, False, self.code)["room"]["members"]
        self.assertTrue(users[0]["ready"])
        self.assertFalse(users[1]["ready"])
        with self.assertRaises(ValueError):
            self.act("ready", ready=True, draftAt=0)
        self.act("plan", draftAt=self.t + 500, fillBot=False, minHumans=8)
        self.assertFalse(self.s["members"][0].get("ready"))
        with self.assertRaises(ValueError):
            self.act("ready", 0, ready=True, draftAt=0)
        self.act("start")
        self.assertEqual(self.s["stage"], "draft")
        with self.assertRaises(ValueError):
            self.act("ready", 0, ready=True, draftAt=0)

    def test_undo_restores_private_queues(self):
        self.act("order", fixed=True, order=list(range(8)))
        self.act("start")
        self.act("queue", 0, id="23")
        self.act("queue", 1, id="23")
        self.act("pick", 0, id="23", at=0)
        self.assertFalse(self.s["members"][1]["queue"])
        with self.assertRaises(ValueError):
            self.act("undo")
        self.act("pause")
        self.act("seconds", seconds=75)
        self.act("undo")
        self.assertEqual(self.s["left"], 75)
        self.assertFalse(self.s["picks"])
        self.assertEqual(self.s["members"][1]["queue"], ["23"])
        self.assertNotIn("queueBefore", json.dumps(self.db.view(99, True, self.code)))
        self.act("forcePick")
        self.assertEqual(self.s["picks"][-1]["id"], "23")
        self.assertEqual(self.s["deadline"], 0)
        self.act("extend")
        self.act("resume")
        self.assertEqual(self.s["deadline"], self.t + 105)

    def test_undo_includes_cpu_double_pick(self):
        self.act("remove", team=7)
        self.act("plan", draftAt=0, fillBot=True, minHumans=7)
        self.act("order", fixed=True, order=list(range(7)))
        self.act("start")
        self.act("pause")
        for _ in range(7):
            self.act("forcePick")
        self.assertEqual(len(self.s["picks"]), 9)
        self.act("undo")
        self.assertEqual(len(self.s["picks"]), 6)
        self.assertEqual(game.turn(self.s), 6)
        self.assertFalse(self.s["members"][-1]["roster"])

    def test_market_balance_and_week_lock(self):
        self.draft()
        self.act("balance", team=0, amount=170, reason="Исправление бюджета")
        with self.assertRaises(ValueError):
            self.act("balance", team=0, amount=200, reason=" ")
        self.assertEqual(self.s["members"][0]["budget"], 170)
        self.act("tradeRules", enabled=False, until=14)
        with self.assertRaises(ValueError):
            self.act("block", 0, id=self.s["members"][0]["roster"][0])
        self.act("tradeRules", enabled=True, until=14)
        self.act("block", 0, id=self.s["members"][0]["roster"][0])
        self.act("lock")
        self.act("unlock")
        self.assertFalse(self.s["locked"])
        self.act("lock")
        self.fresh(1)
        with self.assertRaises(ValueError):
            self.act("unlock")
        self.fresh(0)
        with self.assertRaises(ValueError):
            self.act("unlock")
        self.finish()
        self.assertFalse(game.trading(self.s))
        with self.assertRaises(ValueError):
            self.act("offer", 0)

    def test_disable_advance_per_league(self):
        self.draft()
        server = Server(self.db, SimpleNamespace(recap_season="2"), None)
        server.auto = True
        self.act("advanceMode", enabled=False)
        server.on_advance("Week advanced → Week 15", True)
        server.prepare_advance((2, 15))
        self.assertFalse(self.s["locked"])
        self.act("advanceMode", enabled=True)
        server.prepare_advance((2, 15))
        self.assertTrue(self.s["locked"])

    def test_six_team_playoffs_byes_and_reseeding(self):
        self.draft(6)
        self.assertEqual(playoffs.first(self.s), 16)
        self.finish()
        self.finish()
        self.assertEqual(game.pairs(self.s), [[2, 5], [3, 4]])
        self.assertTrue(game.on_bye(self.s, 1))
        self.assertTrue(game.is_contender(self.s, 0))
        self.assertFalse(game.is_contender(self.s, 6))
        self.finish([80, 70, 0, 9, 2, 4, 0, 0])
        self.assertEqual(game.pairs(self.s), [[0, 5], [1, 3]])
        self.finish()
        self.assertEqual(game.pairs(self.s), [[0, 1]])
        self.finish()
        self.assertEqual(self.s["champion"], 0)
        self.assertEqual(game.table(self.s)[0]["d"], 2)
        self.assertTrue(self.db.history(self.s)["champions"])

    def test_eight_team_playoffs(self):
        self.draft(8)
        self.finish()
        self.finish()
        self.assertEqual(game.pairs(self.s), [[0, 7], [1, 6], [2, 5], [3, 4]])
        self.finish([0, 5, 0, 2, 0, 4, 0, 1])
        self.assertEqual(game.pairs(self.s), [[1, 7], [3, 5]])
        self.finish()
        self.assertEqual(game.pairs(self.s), [[1, 3]])

    def test_top_two_final_only(self):
        self.draft(2)
        for _ in range(4):
            self.finish([0, 0, 8, 7, 0, 0, 0, 0])
        self.assertEqual(game.pairs(self.s)[0], [2, 3])
        self.finish()
        self.assertEqual(self.s["champion"], 2)
        self.assertEqual(len(game.table(self.s)), 8)


class TelegramIdentity(unittest.IsolatedAsyncioTestCase):
    async def test_only_telegram_username_in_league(self):
        db = Store(":memory:")
        db.catalog(fixture())
        code = db.change(
            "", 90, True, dict(action="create", name="MEGA", n=4, week=5, end=18), now()
        )
        server = Server(
            db, SimpleNamespace(bot_token="dummy", admin_ids={90}), AsyncMock()
        )
        with patch.object(server, "sync", return_value=None):
            async with TestClient(TestServer(make_app(server))) as client:
                t = now()

                async def api(uid, handle, ts, **payload):
                    return await client.post(
                        "/api",
                        headers={"X-Telegram": signed(uid, ts, handle)},
                        json=dict(code=code, **payload),
                    )

                res = await api(
                    20,
                    "real_user",
                    t - 3,
                    action="join",
                    name="Club A",
                    username="intruder",
                )
                state = (await res.json())["room"]
                self.assertEqual(state["members"][0]["username"], "real_user")
                res = await api(20, "new_user", t - 2, action="state")
                state = (await res.json())["room"]
                self.assertEqual(state["members"][0]["username"], "new_user")
                res = await api(20, "old_user", t - 3, action="state")
                self.assertEqual(
                    (await res.json())["room"]["members"][0]["username"], "new_user"
                )
                res = await api(21, "nonmember", t, action="join", name="Club A")
                self.assertEqual(res.status, 409)
                self.assertIsNone(db.username(21))
                res = await api(21, None, t, action="state")
                self.assertIsNone((await res.json())["room"])
                res = await api(20, None, t, action="state")
                self.assertEqual(
                    (await res.json())["room"]["members"][0]["username"], ""
                )
                res = await api(
                    20,
                    None,
                    t,
                    action="leagueName",
                    admin=True,
                    rev=state["rev"],
                    name="Other",
                )
                self.assertEqual(res.status, 409)
