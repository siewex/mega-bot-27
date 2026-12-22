import base64
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from aiohttp.test_utils import TestClient, TestServer
from PIL import Image

from . import analytics, avatars
from .service import Server, Store, make_app
from .test_fantasy import fixture, signed


def sample_photo(size=256):
    buf = BytesIO()
    Image.effect_noise((size, size), 65).save(
        buf, format="JPEG", quality=80, comment=b"mock metadata"
    )
    return base64.b64encode(buf.getvalue()).decode("ascii")


class DraftLottery(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name) / "league.sqlite3"
        self.db = Store(self.path)
        self.addCleanup(lambda: self.db.db.close())
        self.db.catalog(fixture())
        self.code = self.db.change(
            "",
            95,
            True,
            dict(action="create", name="League", week=8, end=18, n=8),
            5000,
        )
        self.db.update_week(2, 8, dict(done=0, total=16, stamp=5000))
        for i in range(7):
            self.act("join", i, name=f"Club {i}")

    @property
    def room(self):
        return self.db.rooms[self.code]

    def act(self, a, u=95, **d):
        self.db.change(
            self.code, u, u == 95, dict(action=a, rev=self.room["rev"], **d), 5000
        )

    def test_draw_survives_restart_and_actual_draft(self):
        self.act("join", 7, name="Club 7")
        self.act("lottery")
        order = self.room["lottery"]["slots"]
        self.assertEqual(sorted(order), list(range(8)))
        self.db.db.close()
        self.db = Store(self.path)
        self.assertEqual(
            self.db.view(0, False, self.code)["room"]["lottery"]["slots"], order
        )
        with self.assertRaises(ValueError):
            self.act("lottery")
        with self.assertRaises(ValueError):
            self.act("access", enabled=True)
        with self.assertRaises(ValueError):
            self.act("order", fixed=False, order=list(range(8)))
        self.act("start")
        self.assertEqual([x["uid"] for x in self.room["members"]], order)
        with self.assertRaises(ValueError):
            self.act("cancelDraw")
        self.assertEqual(self.room["lottery"]["slots"], list(range(8)))

    def test_odd_including_cpu_first(self):
        with self.assertRaises(ValueError):
            self.act("lottery")
        self.act("plan", draftAt=5210, fillBot=True, minHumans=7)
        with patch(
            "fantasy.commission.secrets.SystemRandom.shuffle", lambda _, x: x.reverse()
        ):
            self.act("lottery")
        self.assertEqual(self.room["lottery"]["slots"][0], -1)
        self.assertTrue(self.room["joinClosed"])
        with self.assertRaises(ValueError):
            self.act("join", 7, name="Late Club")
        with self.assertRaises(ValueError):
            self.act("plan", draftAt=0, fillBot=False, minHumans=8)
        self.act("plan", draftAt=5300, fillBot=True, minHumans=7)
        server = Server(self.db, SimpleNamespace(), AsyncMock())
        with patch("fantasy.service.now", return_value=5300):
            self.db.update_week(2, 8, dict(done=0, total=16, stamp=5300))
            server.scheduled_drafts(5300)
        self.assertEqual(self.room["stage"], "draft")
        self.assertTrue(self.room["members"][0]["bot"])
        self.assertEqual(self.room["picks"][0]["team"], 0)
        self.assertEqual(self.room["members"][1]["uid"], 6)

    def test_cancel_and_membership(self):
        self.act("plan", draftAt=0, minHumans=7, fillBot=True)
        self.act("access", enabled=False)
        self.act("lottery")
        self.act("cancelDraw")
        self.assertTrue(self.room["joinClosed"])
        self.act("access", enabled=True)
        self.act("lottery")
        self.assertEqual(self.room["drawCount"], 2)
        self.act("leave", 0)
        self.assertNotIn("lottery", self.room)
        self.assertIn("отменена", self.room["audit"][0][-1])
        self.assertFalse(self.room["joinClosed"])

    def test_avatar_persistence_and_clearing(self):
        self.db.set_avatar(self.code, 1, avatars.thumbnail(sample_photo()))
        v = self.db.view(1, False, self.code)
        key = v["room"]["members"][1]["badge"]
        self.db.db.close()
        self.db = Store(self.path)
        self.assertEqual(self.db.view(4, False, self.code)["badges"], v["badges"])
        self.assertFalse(
            self.db.view(4, False, self.code, cached_badges=[key])["badges"]
        )
        self.assertNotIn("badges", self.db.view(30, False, self.code))
        self.act("order", fixed=True, order=list(reversed(range(7))))
        self.assertEqual(
            self.db.view(1, False, self.code)["room"]["members"][5]["badge"], key
        )
        self.act("remove", team=5)
        self.assertFalse(self.db.view(4, False, self.code)["badges"])


class AvatarApi(unittest.IsolatedAsyncioTestCase):
    async def test_signed_private_upload(self):
        db = Store(":memory:")
        db.catalog(fixture())
        code = db.change(
            "",
            90,
            True,
            dict(action="create", n=2, name="League", week=5, end=18),
            5000,
        )
        db.change(code, 4, False, dict(action="join", name="Team A"), 5000)
        server = Server(
            db, SimpleNamespace(bot_token="dummy", admin_ids={90}), AsyncMock()
        )
        image = sample_photo()
        self.assertGreater(len(image), 8192)
        with patch.object(server, "sync", return_value=None):
            async with TestClient(TestServer(make_app(server))) as client:

                async def post(user, photo, path="/avatar", **options):
                    return await client.post(
                        path,
                        headers={"X-Telegram": signed(user)},
                        json=dict(code=code, action="avatar", photo=photo, **options),
                    )

                self.assertEqual((await post(90, image)).status, 409)
                self.assertEqual((await post(4, image, team=0)).status, 409)
                self.assertEqual((await post(4, image, "/api")).status, 413)
                for bad in [
                    "%%",
                    sample_photo(40),
                    "a" * 160001,
                    base64.b64encode(b"<svg></svg>").decode(),
                ]:
                    self.assertEqual((await post(4, bad)).status, 409)
                res = await post(4, image)
                self.assertEqual(res.status, 200)
                result = await res.json()
                thumb = result["badges"][result["room"]["members"][0]["badge"]]
                with Image.open(BytesIO(base64.b64decode(thumb))) as pic:
                    self.assertEqual(pic.size, (192, 192))
                    self.assertNotIn("comment", pic.info)
                self.assertFalse((await (await post(4, None)).json())["badges"])


class WeeklyPower(unittest.TestCase):
    def sample(self, *rows):
        return dict(
            n=4,
            end=7,
            results=[
                dict(points=row, pairs=[[0, 1], [2, 3]], week=i + 1)
                for i, row in enumerate(rows)
            ],
        )

    def test_tied_teams_and_previous_rank(self):
        s = self.sample([10, 10, 10, 10], [4, 3, 2, 1])
        first, second = analytics.power_rankings(s)
        self.assertTrue(
            all(
                x["rank"] == 1 and x["score"] == 50 and x["move"] is None
                for x in first["rows"]
            )
        )
        self.assertEqual(second["rows"][3]["move"], -3)
        self.assertEqual(second["rows"][0]["score"], 77.5)

    def test_all_play_vs_schedule(self):
        rows = analytics.power_rankings(self.sample([1, 2, 3, 4]))[0]["rows"]
        self.assertEqual([x["team"] for x in rows], [3, 2, 1, 0])
        self.assertEqual([x["score"] for x in rows], [100, 53.3, 46.7, 0])

    def test_last_three_only_and_postseason_freeze(self):
        s = self.sample(*([[3, 2, 1, 0]] * 2 + [[0, 1, 2, 3]] * 4))
        weeks = analytics.power_rankings(s)
        self.assertEqual(len(weeks), 5)
        self.assertEqual(weeks[-1]["rows"][0]["form"], 100)
        self.assertEqual(weeks[-1]["rows"][-1]["form"], 0)
        self.assertEqual(weeks[-1]["rows"][0]["score"], 72)
        self.assertEqual(analytics.power_rankings(self.sample()), [])
