"""One bot process serves Telegram, private leagues and a persistent Neon cache."""

import asyncio
import json
import logging
import os
import re
import secrets
import sqlite3
import time
from collections import defaultdict
from pathlib import Path

from aiogram.utils.web_app import safe_parse_webapp_init_data
from aiohttp import ClientSession, web

from . import engine as game
from .neon import Feed

BASE = Path(__file__).parent
LOG = logging.getLogger("mega.fantasy")
STATIC = {
    "app.js": BASE / "app.js",
    "style.css": BASE / "style.css",
    "": BASE / "index.html",
}
for filename in ("Roboto.ttf", "Anton-Regular.ttf"):
    STATIC[filename] = BASE.parent / "prime_time" / filename


def now():
    return int(time.time())


def identify(token, raw):
    try:
        info = safe_parse_webapp_init_data(token=token, init_data=raw)
        if info.user and -60 <= time.time() - info.auth_date.timestamp() < 12 * 3600:
            return info.user.id
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
        pass
    raise web.HTTPUnauthorized(
        text="Откройте приложение заново через /fantasy в Telegram"
    )


class Store:
    def __init__(self, path):
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)"
        )
        self.rooms = {
            k[2:]: json.loads(v)
            for k, v in self.db.execute("SELECT k,v FROM kv WHERE k LIKE 'r:%'")
        }
        self.catalogs = {
            int(k[2:]): json.loads(v)
            for k, v in self.db.execute("SELECT k,v FROM kv WHERE k LIKE 'c:%'")
        }
        self.weeks = {
            k[2:]: json.loads(v)
            for k, v in self.db.execute("SELECT k,v FROM kv WHERE k LIKE 'w:%'")
        }

    def save(self, key, value):
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO kv VALUES (?,?)",
                (key, json.dumps(value, ensure_ascii=False)),
            )

    def put(self, code, s):
        self.save("r:" + code, s)
        self.rooms[code] = s

    def current(self):
        return self.catalogs.get(max(self.catalogs, default=0))

    def catalog(self, cat):
        season = cat["season"]
        # Retain departed players for existing lineups and historical scores.
        old = self.catalogs.get(season, {}).get("players", {})
        for pid, p in old.items():
            if pid not in cat["players"]:
                cat["players"][pid] = dict(p, inactive=True)
        self.save("c:" + str(season), cat)
        self.catalogs[season] = cat

    def week(self, s):
        return self.weeks.get(f"{s['season']}/{s['week']}", {})

    def update_week(self, season, week, data):
        key = f"{season}/{week}"
        self.save("w:" + key, data)
        self.weeks[key] = data
        for code, s in list(self.rooms.items()):
            if (
                (s["season"], s["week"]) == (season, week)
                and s["stage"] == "season"
                and data["done"]
                and not s["locked"]
            ):
                self.put(
                    code,
                    dict(
                        s,
                        locked=True,
                        rev=s["rev"] + 1,
                        trades=[],
                        members=[dict(t, claim=None) for t in s["members"]],
                    ),
                )

    def change(self, code, uid, admin, d, stamp):
        # No await between read and durable commit. One writer, rollback by discarding this copy.
        if d["action"] == "create":
            game.check(admin)
            cat = self.current()
            game.check(cat, "Загружаем NeonSportz")
            s = game.create(d, cat)
            code = secrets.token_hex(5).upper()
        else:
            game.check(code in self.rooms, "Код лиги не найден")
            s = json.loads(json.dumps(self.rooms[code]))
            cat = self.catalogs[s["season"]]
            week = self.week(s)
            if d["action"] not in ("join", "queue", "notify"):
                game.check(
                    d.get("rev") == s["rev"], "Данные изменились. Повторите действие"
                )
            if d["action"] in ("start", "close"):
                game.check(
                    stamp - week.get("stamp", 0) < 900 and week.get("total"),
                    "Обновите данные недели перед подтверждением",
                )
            if d["action"] == "start":
                game.check(
                    cat["season"] == self.current()["season"]
                    and cat["current"] <= s["week"],
                    "Неделя уже прошла. Создайте лигу с другой датой старта",
                )
            if s["stage"] == "season" and d["action"] in (
                "swap",
                "claim",
                "offer",
                "accept",
                "waivers",
            ):
                game.check(
                    week.get("total") and stamp - week.get("stamp", 0) < 1200,
                    "Ждём подтверждения расписания недели от NeonSportz",
                )
            game.action(s, uid, admin, d, cat["players"], week, stamp)
            if d["action"] not in ("queue", "notify"):
                s["rev"] += 1
        self.put(code, s)
        return code

    def tick(self, stamp):
        for code, s in list(self.rooms.items()):
            if s["stage"] == "draft" and 0 < s["deadline"] <= stamp:
                copy = json.loads(json.dumps(s))
                if game.tick(copy, self.catalogs[s["season"]]["players"], stamp):
                    self.put(code, copy)
                    yield code

    def view(self, uid, admin, code, cached=0):
        rooms = [
            dict(
                code=k,
                name=r["name"],
                stage=r["stage"],
                count=len(r["members"]),
                n=r["n"],
                season=r["season"],
            )
            for k, r in self.rooms.items()
            if admin or game.seat(r, uid) >= 0
        ]
        s = self.rooms.get(code)
        if not s or (not admin and game.seat(s, uid) < 0):
            s = None
        cat = self.catalogs[s["season"]] if s else self.current()
        data = dict(admin=admin, rooms=rooms, now=now(), room=None)
        if not cat:
            return data
        data.update(season=cat["season"], current=cat["current"], stamp=cat["stamp"])
        if cached != cat["stamp"]:
            data["players"] = list(cat["players"].values())
        if not s:
            return data
        me = game.seat(s, uid)
        members = [dict(name=t["name"], roster=t["roster"]) for t in s["members"]]
        private = (
            {k: s["members"][me][k] for k in ("claim", "queue", "notify")}
            if me >= 0
            else {}
        )
        feed = self.week(s)
        adp = defaultdict(list)
        for r in self.rooms.values():
            if (
                r["season"] == s["season"]
                and r["n"] == s["n"]
                and r["stage"] in ("season", "done")
            ):
                for i, p in enumerate(r["picks"], 1):
                    adp[p["id"]].append(i)
        data["room"] = dict(
            s,
            me=me,
            code=code,
            members=members,
            **private,
            adp={p: round(sum(x) / len(x), 1) for p, x in adp.items()},
            trades=[x for x in s["trades"] if me in (x["src"], x["dst"])],
            turn=game.turn(s),
            table=game.table(s),
            pairs=game.pairs(s),
            feed=feed,
            points=game.score(s, feed),
        )
        return data


class Server:
    def __init__(self, store, settings, bot):
        self.store, self.settings, self.bot = store, settings, bot
        self.tasks = set()
        self.limits = {}
        self.profiles = {}
        self.busy = set()
        self.profile_limit = asyncio.Semaphore(4)
        self.error = ""
        self.syncing = False
        self.pending = False

    def spawn(self, coro):
        task = asyncio.create_task(coro)
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    async def notice(self, uid, text):
        try:
            await self.bot.send_message(uid, text + "\n/fantasy")
        except Exception as e:
            LOG.warning("Fantasy notice failed: %s", type(e).__name__)

    def notify(self, code):
        s = self.store.rooms[code]
        if s["stage"] == "draft" and s["deadline"]:
            t = s["members"][game.turn(s)]
            if t["notify"]:
                self.spawn(
                    self.notice(
                        t["uid"],
                        f"🏈 {s['name']} • Ваш выбор №{len(s['picks']) + 1}. На ход {s['seconds']} сек.",
                    )
                )
        elif s["stage"] in ("season", "done"):
            info = (
                f"Неделя {s['week']}. Проверьте стартовый состав."
                if s["stage"] == "season"
                else "Чемпион — " + s["members"][s["champion"]]["name"]
            )
            for t in s["members"]:
                if t["notify"]:
                    self.spawn(self.notice(t["uid"], s["name"] + " • " + info))

    async def timer(self):
        while True:
            try:
                for code in self.store.tick(now()):
                    self.notify(code)
            except Exception:
                LOG.exception("Fantasy timer")
            await asyncio.sleep(1)

    async def sync(self, refresh=False):
        if self.syncing:
            self.pending = True
            return
        self.syncing = True
        errors = []
        try:
            current = self.store.current()
            targets = {
                (r["season"], r["week"])
                for r in self.store.rooms.values()
                if r["stage"] != "done"
            }
            for season, week in sorted(targets):
                try:
                    self.store.update_week(
                        season, week, await self.feed.week(season, week)
                    )
                except Exception:
                    LOG.exception("Neon week sync")
                    errors.append("Неделя не обновилась")
            if refresh or not current or now() - current["stamp"] > 3600:
                try:
                    self.store.catalog(await self.feed.catalog())
                except Exception:
                    LOG.exception("Neon roster sync")
                    errors.append("Не удалось обновить игроков")
            self.error = " • ".join(set(errors))
        finally:
            self.syncing = False
            if self.pending:
                self.pending = False
                self.spawn(self.sync())

    async def worker(self):
        while True:
            await self.sync()
            await asyncio.sleep(600 if self.store.current() else 60)

    async def profile(self, uid, d):
        cat = self.store.catalogs[int(d["season"])]
        p = cat["players"][d["id"]]
        season = cat["season"] - int(bool(d.get("previous")))
        if season <= 0:
            return []
        key = (p["neon"], season)
        if key in self.profiles and now() - self.profiles[key][0] < 900:
            return self.profiles[key][1]
        if (uid, key) in self.busy:
            raise web.HTTPTooManyRequests(text="Дождитесь загрузки профиля")
        self.busy.add((uid, key))
        try:
            async with self.profile_limit:
                values = await self.feed.profile(*key)
            self.profiles[key] = (now(), values)
            return values
        finally:
            self.busy.discard((uid, key))

    async def api(self, request):
        uid = identify(self.settings.bot_token, request.headers.get("X-Telegram", ""))
        admin = uid in self.settings.admin_ids
        stamp = now()
        t, n = self.limits.get(uid, (stamp, 0))
        if stamp - t >= 60:
            t, n = stamp, 0
        if n >= 100:
            raise web.HTTPTooManyRequests(
                text="Слишком много запросов. Подождите минуту"
            )
        self.limits[uid] = (t, n + 1)
        try:
            d = await request.json()
            a = d["action"]
            code = str(d.get("code", "")).strip().upper()
            if a == "profile":
                return web.json_response(await self.profile(uid, d))
            if a == "sync":
                game.check(admin)
                game.check(
                    stamp - getattr(self, "manual", 0) >= 60,
                    "Обновление доступно раз в минуту",
                )
                self.manual = stamp
                self.spawn(self.sync(True))
            elif a != "state":
                code = self.store.change(code, uid, admin, d, stamp)
                if a in ("start", "pick", "resume", "close"):
                    self.notify(code)
                if a in ("create", "close"):
                    self.spawn(self.sync())
            data = self.store.view(uid, admin, code, d.get("cached"))
            return web.json_response(
                dict(data, error=self.error, syncing=self.syncing),
                headers={"Cache-Control": "no-store"},
            )
        except (KeyError, IndexError, TypeError, AttributeError, OverflowError):
            raise web.HTTPBadRequest(text="Неверные данные")
        except ValueError as e:
            raise web.HTTPConflict(
                text=str(e) if str(e)[:1].isupper() else "Проверьте выбранные данные"
            )
        except web.HTTPException:
            raise
        except Exception:
            LOG.exception("Fantasy API")
            raise web.HTTPServiceUnavailable(
                text="Сервис временно недоступен. Повторите позже"
            )

    async def life(self, app):
        async with ClientSession() as session:
            self.feed = Feed(session)
            self.spawn(self.worker())
            self.spawn(self.timer())
            yield
            self.pending = False
            for t in list(self.tasks):
                t.cancel()
            await asyncio.gather(*self.tasks, return_exceptions=True)
            self.store.db.close()


async def static(request):
    name = request.match_info.get("name", "")
    file = STATIC.get(name)
    if re.fullmatch("[A-Z]{2,3}\\.png", name):
        file = BASE.parent / "logos" / name
    if not file or not file.is_file():
        raise web.HTTPNotFound()
    return web.FileResponse(
        file,
        headers={
            "Cache-Control": "no-cache",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' https://static.www.nfl.com data:; connect-src 'self'; frame-src https://*.telegram.org",
        },
    )


async def health(request):
    return web.json_response({"status": "ok"})


def make_app(server):
    app = web.Application(client_max_size=8192)
    app.router.add_get("/", static)
    app.router.add_get("/health", health)
    app.router.add_post("/api", server.api)
    app.router.add_get("/{name}", static)
    app.cleanup_ctx.append(server.life)
    return app


async def start(settings, bot):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    service = Server(Store(settings.data_dir / "fantasy.sqlite3"), settings, bot)
    runner = web.AppRunner(make_app(service), access_log=None)
    await runner.setup()
    try:
        port = int(os.getenv("PORT", "8080"))
        await web.TCPSite(runner, "0.0.0.0", port).start()
        LOG.info("MEGA Fantasy • port %s", port)
    except Exception:
        await runner.cleanup()
        raise
    return runner
