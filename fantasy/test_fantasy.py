import hashlib
import hmac
import json
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from urllib.parse import urlencode

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from . import engine as g
from .neon import merge_weeks, project_depth, rank, workload
from .service import Server, Store, identify, make_app


def fixture():
    players = {}
    for i in range(128):
        for j, pos in enumerate(("QB", "RB", "WR", "TE")):
            pid = str(4 * i + j)
            players[pid] = dict(
                id=pid,
                pos=pos,
                pts=100000 - 4 * i - j,
                name="Player " + pid,
                games=12,
                ovr=i,
            )
    return dict(season=2, current=4, stamp=100, players=rank(players))


def signed(uid, stamp=None, username=None):
    raw = dict(
        user=json.dumps(
            dict(id=uid, first_name="Test", is_bot=False, username=username)
        ),
        auth_date=str(stamp or int(time.time())),
    )
    key = hmac.digest(b"WebAppData", b"dummy", "sha256")
    msg = "\n".join(k + "=" + v for k, v in sorted(raw.items()))
    return urlencode(
        dict(raw, hash=hmac.new(key, msg.encode(), hashlib.sha256).hexdigest())
    )


class League(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = Path(self.temp.name) / "test.sqlite3"
        self.db = Store(self.path)
        self.db.catalog(fixture())
        self.code = ""
        self.now = 20000

    def tearDown(self):
        self.db.db.close()
        self.temp.cleanup()

    @property
    def s(self):
        return self.db.rooms[self.code]

    def act(self, action, uid=0, **params):
        payload = dict(action=action)
        if self.code:
            payload.update(rev=self.s["rev"], week=self.s["week"])
        payload.update(params)
        self.code = self.db.change(self.code, uid, uid == 0, payload, self.now)

    def start(self, n=4):
        self.act("create", n=n, name="MEGA", week=5, end=8)
        for i in range(n):
            self.act("join", i + 1, name="FC " + str(i))
        self.db.update_week(2, 5, dict(done=0, total=16, stamp=self.now, scores={}))
        self.act("start")

    def complete(self, n=4):
        self.start(n)
        for _ in range(n * 12):
            self.now += 60
            self.assertEqual(list(self.db.tick(self.now)), [self.code])
        self.assertEqual(self.s["stage"], "season")

    def test_16_draft_and_private_data(self):
        self.complete(16)
        picks = self.s["picks"]
        self.assertEqual(len(set(x["id"] for x in picks)), 192)
        self.assertEqual(
            [x["team"] for x in picks[:32]], list(range(16)) + list(reversed(range(16)))
        )
        for t in self.s["members"]:
            self.assertEqual(len(t["roster"]), 12)
            for i, p in enumerate(t["roster"]):
                self.assertTrue(g.fits(self.db.current()["players"][p]["pos"], i))
        self.assertNotIn('"uid"', json.dumps(self.db.view(1, False, self.code)))
        self.assertEqual(self.db.view(99, False, self.code)["rooms"], [])
        self.assertIsNone(self.db.view(99, False, self.code)["room"])

    def test_queue_and_restart(self):
        self.start()
        uid = self.s["members"][0]["uid"]
        self.act("queue", uid, id="20")
        self.act("pause")
        self.db.db.close()
        self.db = Store(self.path)
        self.assertEqual(list(self.db.tick(self.now + 90)), [])
        self.now += 90
        self.act("resume")
        self.assertEqual(list(self.db.tick(self.now + 60)), [self.code])
        self.assertEqual(self.s["picks"][0], dict(id="20", auto=True, team=0))
        self.assertEqual(self.s["members"][0]["queue"], [])

    def test_wrong_turn_stale_and_duplicate(self):
        self.start()
        a, b = [t["uid"] for t in self.s["members"][:2]]
        with self.assertRaises(ValueError):
            self.act("pick", b, id="1", at=0)
        self.act("pick", a, id="1", at=0)
        with self.assertRaises(ValueError):
            self.act("pick", b, id="1", at=1)
        with self.assertRaises(ValueError):
            self.act("pick", b, id="2", at=0)
        self.assertEqual(len(self.s["picks"]), 1)

    def test_locks_history_playoffs(self):
        self.complete()
        for week in range(5, 9):
            scores = {
                p: i * 100 for i, t in enumerate(self.s["members"]) for p in t["roster"]
            }
            self.db.update_week(
                2, week, dict(done=1, total=2, stamp=self.now, scores=scores)
            )
            self.assertTrue(self.s["locked"])
            with self.assertRaises(ValueError):
                self.act("swap", 1, a="3", b="4")
            with self.assertRaises(ValueError):
                self.act("close")
            self.db.update_week(
                2, week, dict(done=2, total=2, stamp=self.now, scores=scores)
            )
            self.act("close")
        self.assertEqual(self.s["champion"], 3)
        self.assertEqual(self.s["results"][-1]["points"][3], 2100)
        self.assertEqual(len(self.s["results"][-1]["pairs"]), 1)
        self.assertEqual(len(self.s["results"][-2]["pairs"]), 2)
        self.assertEqual(g.table(self.s)[0]["w"], 2)
        self.assertEqual(self.s["stage"], "done")
        with self.assertRaises(ValueError):
            self.act("close")

    def test_claim_priority_and_exchange(self):
        self.complete()
        self.db.update_week(2, 5, dict(done=0, total=16, stamp=self.now, scores={}))
        for t in self.s["members"]:
            self.act("claim", t["uid"], id="401", old=t["roster"][1])
        self.act("waivers")
        self.assertEqual(self.s["members"][3]["roster"][1], "401")
        self.assertEqual(self.s["priority"][-1], 3)
        a, b = self.s["members"][:2]
        x, y = a["roster"][0], b["roster"][0]
        self.act("offer", a["uid"], give=x, get=y, team=1)
        key = self.s["trades"][0]["key"]
        with self.assertRaises(ValueError):
            self.act("accept", a["uid"], key=key)
        self.act("accept", b["uid"], key=key)
        self.assertEqual(self.s["members"][0]["roster"][0], y)
        self.assertEqual(self.s["members"][1]["roster"][0], x)

    def test_two_team_final_and_stale_feed(self):
        self.complete(2)
        p = self.s["members"][0]
        with self.assertRaisesRegex(ValueError, "Ждём"):
            self.act(
                "swap", p["uid"], a=p["roster"][1], b=p["roster"][2], rev=self.s["rev"]
            )
        for w in range(5, 9):
            self.db.update_week(
                2, w, dict(done=1, total=1, stamp=self.now, scores={p["roster"][0]: 42})
            )
            self.act("close")
        self.assertEqual(self.s["results"][-1]["pairs"], [[0, 1]])
        self.assertEqual(self.s["champion"], 0)
        self.assertEqual(g.table(self.s)[0]["w"], 3)

    def test_adr_independent_of_ovr(self):
        p = fixture()["players"]
        self.assertEqual(p["0"]["adr"], 1)
        p["0"].update(games=0, pts=None, ovr=99)
        self.assertIsNone(rank(p)["0"]["adr"])
        self.assertEqual(p["1"]["adr"], 1)

    def test_traded_player_and_playoffs(self):
        values = [
            dict(weekIndex=i, fantasy_points=v)
            for i, v in [(0, "5.40"), (0, "5.40"), (1, "-0.18"), (18, "45.80")]
        ]
        self.assertEqual(sum(r["pts"] for r in merge_weeks(values)), 522)
        with self.assertRaises(ValueError):
            merge_weeks(values + [dict(weekIndex=1, fantasy_points="9")])

    def test_telegram(self):
        self.assertEqual(identify("dummy", signed(123)), 123)
        for raw in ("", signed(1, 1), signed(123).replace("123", "222")):
            with self.assertRaises(web.HTTPUnauthorized):
                identify("dummy", raw)


class DepthChart(unittest.TestCase):
    def test_role_metrics(self):
        row = dict(passTotalAtt=31, rushTotalAtt=12, recTotalCatches=4)
        for pos, expected in (("QB", 31), ("HB", 16), ("WR", 4), ("TE", 4)):
            self.assertEqual(workload(dict(row, player__position=pos)), expected)
        self.assertEqual(workload(dict(player__position="HB", rushTotalAtt=None)), 0)

    def players(self):
        return {
            str(i): dict(
                id=str(i),
                name="Player " + str(i),
                team="KC",
                pos="RB",
                injury=0,
                ir=False,
                suspended=False,
                ovr=94 - i,
                pts=100 - i,
                games=2,
            )
            for i in range(6)
        }

    def test_usage_beats_ovr_only_in_chart(self):
        pool = rank(self.players())
        before = [(p["id"], p["adr"], p["pts"]) for p in pool.values()]
        project_depth(
            pool,
            {("0", "KC"): 45, ("1", "KC"): 20, ("2", "KC"): 30},
            {("0", "KC"): 3, ("1", "KC"): 9, ("2", "KC"): 9, ("3", "LV"): 50},
        )
        self.assertEqual([p["depth"] for p in pool.values()], [3, 2, 1, 4, 5, 6])
        self.assertEqual(pool["3"]["volume3"], 0)
        self.assertEqual(before, [(p["id"], p["adr"], p["pts"]) for p in pool.values()])

    def test_position_club_and_unavailable(self):
        pool = self.players()
        pool["0"]["injury"] = 1
        pool["1"]["ir"] = True
        pool["2"]["suspended"] = True
        pool["3"]["pos"] = "WR"
        pool["4"]["team"] = "NYJ"
        project_depth(pool, {}, None)
        self.assertEqual(
            [p["depth"] for p in pool.values()], [None, None, None, 1, 1, 1]
        )

    def test_season_then_ovr_fallback(self):
        pool = self.players()
        project_depth(pool, {("4", "KC"): 5, ("5", "KC"): 5}, None)
        self.assertEqual([p["depth"] for p in pool.values()], [3, 4, 5, 6, 1, 2])
        self.assertIsNone(pool["4"]["volume3"])


class Web(unittest.IsolatedAsyncioTestCase):
    async def test_group_and_private_button(self):
        import main

        message = SimpleNamespace(
            chat=SimpleNamespace(type="private"), answer=AsyncMock()
        )
        with (
            patch.object(main, "FANTASY_URL", "https://demo.invalid"),
            patch.object(main, "BOT_USER", SimpleNamespace(username="DemoBot")),
            patch.object(main, "chat_allowed", return_value=True),
        ):
            await main.cmd_fantasy(message)
            button = message.answer.await_args.kwargs["reply_markup"].inline_keyboard[
                0
            ][0]
            self.assertEqual(button.web_app.url, "https://demo.invalid/")
            message.chat.type = "group"
            await main.cmd_fantasy(message)
            button = message.answer.await_args.kwargs["reply_markup"].inline_keyboard[
                0
            ][0]
            self.assertEqual(button.url, "https://t.me/DemoBot?start=fantasy")

    async def test_main_app_opens_in_allowed_group(self):
        import main

        message = SimpleNamespace(
            chat=SimpleNamespace(type="supergroup"), answer=AsyncMock()
        )
        user = SimpleNamespace(username="DemoBot", has_main_web_app=True)
        with (
            patch.object(main, "FANTASY_URL", "https://demo.invalid"),
            patch.object(main, "BOT_USER", user),
            patch.object(main, "chat_allowed", return_value=False) as allowed,
        ):
            await main.cmd_fantasy(message)
            message.answer.assert_not_awaited()
            allowed.return_value = True
            await main.cmd_fantasy(message)
            button = message.answer.await_args.kwargs["reply_markup"].inline_keyboard[
                0
            ][0]
            self.assertEqual(button.url, "https://t.me/DemoBot?startapp=fantasy")
            self.assertIsNone(button.web_app)

    async def test_server(self):
        store = Store(":memory:")
        store.catalog(fixture())
        server = Server(store, SimpleNamespace(bot_token="dummy", admin_ids={1}), None)
        with patch.object(server, "sync", return_value=None):
            async with TestClient(TestServer(make_app(server))) as client:
                for url in [
                    "/",
                    "/app.js",
                    "/style.css",
                    "/Roboto.ttf",
                    "/NYJ.png",
                    "/health",
                ]:
                    resp = await client.get(url)
                    self.assertEqual(resp.status, 200, url)
                    await resp.read()
                self.assertEqual((await client.get("/service.py")).status, 404)
                self.assertEqual(
                    (await client.post("/api", json={"action": "state"})).status, 401
                )
                for i, expected in [(2, 409), (1, 200)]:
                    resp = await client.post(
                        "/api",
                        headers={"X-Telegram": signed(i)},
                        json=dict(action="create", n=4, week=5, end=18, name="MEGA"),
                    )
                    self.assertEqual(resp.status, expected)
                    if i == 1:
                        data = await resp.json()
                        self.assertTrue(data["admin"])
                        self.assertEqual(data["room"]["me"], -1)
                        self.assertNotIn("dummy", str(data))
