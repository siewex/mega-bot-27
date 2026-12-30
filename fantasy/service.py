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
from datetime import datetime
from pathlib import Path

from aiogram.exceptions import TelegramBadRequest
from aiogram.types import (
    BufferedInputFile,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    WebAppInfo,
)
from aiogram.utils.web_app import safe_parse_webapp_init_data
from aiohttp import ClientSession, web

from . import (
    analytics,
    avatars,
    commission,
    draft_chat,
    draft_clock,
    report,
    rollover,
    waiver_chat,
)
from . import engine as game
from .draft_clock import MOSCOW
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


def verified_user(token, raw):
    try:
        info = safe_parse_webapp_init_data(token=token, init_data=raw)
        if info.user and -60 <= time.time() - info.auth_date.timestamp() < 12 * 3600:
            return info.user, int(info.auth_date.timestamp())
    except (ValueError, KeyError, TypeError, AttributeError, OverflowError):
        pass
    raise web.HTTPUnauthorized(
        text="Откройте приложение заново через /fantasy в Telegram"
    )


def identify(token, raw):
    return verified_user(token, raw)[0].id


class Store:
    def __init__(self, path):
        self.scouting = {}
        self.draft_chat = draft_chat.destination()
        self.waiver_chat = waiver_chat.destination()
        self.db = sqlite3.connect(path)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS avatars (code TEXT, owner INTEGER, token TEXT UNIQUE, photo TEXT NOT NULL, PRIMARY KEY(code,owner))"
        )
        self.rooms = {
            k[2:]: json.loads(v)
            for k, v in self.db.execute("SELECT k,v FROM kv WHERE k LIKE 'r:%'")
        }
        # Never forward a pending report to another group after a configuration change.
        for code, room in self.rooms.items():
            if (
                room.get("waiverPosts")
                and room["waiverPosts"][0]["chat"] != self.waiver_chat
            ):
                room.pop("waiverPosts")
                self.save("r:" + code, room)
        self.catalogs = {
            int(k[2:]): json.loads(v)
            for k, v in self.db.execute("SELECT k,v FROM kv WHERE k LIKE 'c:%'")
        }
        self.weeks = {
            k[2:]: json.loads(v)
            for k, v in self.db.execute("SELECT k,v FROM kv WHERE k LIKE 'w:%'")
        }
        self.handles = {
            int(k[3:]): json.loads(v)
            for k, v in self.db.execute("SELECT k,v FROM kv WHERE k LIKE 'tg:%'")
        }

    def remember(self, user, issued):
        # Never accept a handle supplied by the form or an older Telegram session.
        old = self.handles.get(user.id)
        if old and old[0] >= issued:
            return
        handle = user.username or ""
        if not re.fullmatch(r"[a-zA-Z0-9_]{1,32}", handle):
            handle = ""
        value = [issued, handle]
        self.save("tg:" + str(user.id), value)
        self.handles[user.id] = value

    def username(self, uid):
        return self.handles.get(uid, (0, None))[1]

    def save(self, key, value):
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO kv VALUES (?,?)",
                (key, json.dumps(value, ensure_ascii=False)),
            )

    def set_avatar(self, code, uid, photo):
        s = self.rooms.get(code)
        game.check(
            s and s["stage"] != "done" and game.seat(s, uid) >= 0,
            "Доступно только владельцу команды",
        )
        with self.db:
            if photo is None:
                self.db.execute(
                    "DELETE FROM avatars WHERE code=? AND owner=?", (code, uid)
                )
            else:
                self.db.execute(
                    "INSERT OR REPLACE INTO avatars VALUES (?,?,?,?)",
                    (code, uid, secrets.token_hex(10), photo),
                )

    def put(self, code, s):
        # The next week may already have results when a draft or week closes.
        if s["stage"] == "season" and not s["locked"] and self.week(s).get("done"):
            game.lock(s, now())
        if s["stage"] == "season" and not s["locked"] and s.get("botWeek") != s["week"]:
            cpu = next((t for t in s["members"] if t.get("bot")), None)
            if cpu and self.week(s).get("opponents"):
                cat = self.catalogs[s["season"]]
                game.bot_lineup(cpu, cat["players"], self.forecast(cat, s["week"]))
                s["botWeek"] = s["week"]
        previous = self.rooms.get(code)
        if previous and len(s["members"]) < len(previous["members"]):
            removed = {t["uid"] for t in previous["members"]} - {
                t["uid"] for t in s["members"]
            }
            self.db.executemany(
                "DELETE FROM avatars WHERE code=? AND owner=?",
                [(code, uid) for uid in removed],
            )
        draft_chat.track(previous, s, self.draft_chat)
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
        self.scouting.clear()

    def week(self, s):
        return self.weeks.get(f"{s['season']}/{s['week']}", {})

    def update_week(self, season, week, data):
        key = f"{season}/{week}"
        old = self.weeks.get(key, {})
        data["expectedTotal"] = max(
            data["total"], old.get("expectedTotal", old.get("total", 0))
        )
        self.save("w:" + key, data)
        self.weeks[key] = data
        self.scouting.clear()
        for code, s in list(self.rooms.items()):
            if (
                (s["season"], s["week"]) == (season, week)
                and s["stage"] == "season"
                and data["done"]
                and (not s["locked"] or s.get("manualLock") == week)
            ):
                locked = json.loads(json.dumps(s))
                game.lock(locked, now())
                locked["rev"] += 1
                self.put(code, locked)
            elif (
                (s["season"], s["week"]) == (season, week)
                and s["stage"] == "season"
                and not s["locked"]
                and data.get("opponents")
                and s.get("botWeek") != week
                and any(t.get("bot") for t in s["members"])
            ):
                active = json.loads(json.dumps(s))
                active["rev"] += 1
                self.put(code, active)

    def favorites(self, uid):
        row = self.db.execute(
            "SELECT v FROM kv WHERE k=?", ("watch:" + str(uid),)
        ).fetchone()
        return json.loads(row[0]) if row else []

    def toggle(self, uid, pid, season):
        game.check(pid in self.catalogs[season]["players"])
        watch = self.favorites(uid)
        if pid in watch:
            watch.remove(pid)
        else:
            game.check(len(watch) < 100, "Можно отметить до 100 игроков")
            watch.append(pid)
        self.save("watch:" + str(uid), watch)

    def waiver_report(self, code, uid, admin):
        s = self.rooms.get(code)
        game.check(s, "Код лиги не найден")
        me = game.seat(s, uid)
        game.check(admin or me >= 0, "Нет доступа к этой лиге")
        active = game.bid_rows(s, None if admin else {me})
        active.sort(key=lambda row: (-row["bid"], row["priority"]))
        batches = []
        wins = 0
        for batch in s.get("waiverHistory", []):
            visible = []
            for row in batch["rows"]:
                won = row["status"] == "won"
                wins += int(won)
                if admin or row["team"] == me:
                    visible.append(row)
                elif won:
                    # Only publish the transaction already present in the league log.
                    visible.append(
                        {
                            k: row[k]
                            for k in ("team", "name", "id", "drop", "bid", "status")
                        }
                    )
            if visible:
                batches.append(dict(batch, rows=visible))
        # Old versions only retained successful bids in the public transaction log.
        # Its newest wins have structured records; leave only older ones here.
        legacy = [
            line
            for line in s.get("log", [])
            if re.fullmatch(r"Нед\. \d+ · .+ • \+ .+ · \$\d+", line)
        ][wins:]
        return dict(
            week=s["week"], rev=s["rev"], active=active, batches=batches, legacy=legacy
        )

    def history(self, room):
        chain = []
        while room:
            chain.append(room)
            room = self.rooms.get(room.get("predecessor"))
        return analytics.records(reversed(chain), self.catalogs)

    def forecast(self, cat, week):
        season = cat["season"]
        key = f"{season}/{week}"
        if key not in self.scouting:
            prior = [
                self.weeks[f"{season}/{w}"]
                for w in range(1, week)
                if self.weeks.get(f"{season}/{w}", {}).get("offense")
            ]
            info = analytics.scout(
                cat["players"],
                prior,
                week,
                self.weeks.get(key, {}).get("opponents", {}),
            )
            info["version"] = secrets.token_hex(8)
            self.scouting[key] = info
        return self.scouting[key]

    def change(self, code, uid, admin, d, stamp):
        # No await between read and durable commit. One writer, rollback by discarding this copy.
        old_room = None
        note = None
        if d["action"] == "create":
            game.check(admin)
            cat = self.current()
            game.check(cat, "Загружаем NeonSportz")
            s = game.create(d, cat)
            if d.get("previousRoom"):
                old = self.rooms.get(d["previousRoom"])
                game.check(
                    old and old["stage"] == "done" and old["season"] < s["season"],
                    "Выберите закрытый сезон",
                )
                s["predecessor"] = d["previousRoom"]
            code = secrets.token_hex(5).upper()
        else:
            game.check(code in self.rooms, "Код лиги не найден")
            old_room = self.rooms[code]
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
                    "Проверьте сезон и первую неделю в настройках формата",
                )
            if s["stage"] == "season" and d["action"] in (
                "swap",
                "claim",
                "offer",
                "accept",
                "block",
                "waivers",
            ):
                game.check(
                    week.get("total") and stamp - week.get("stamp", 0) < 1200,
                    "Ждём подтверждения расписания недели от NeonSportz",
                )
            if d["action"] in commission.ACTIONS:
                game.check(admin, "Только для комиссионера")
                if d["action"] == "format":
                    game.check(
                        cat["season"] == self.current()["season"], "Сезон уже завершён"
                    )
                    existing = self.weeks.get(f"{s['season']}/{d['start']}", {})
                    game.check(
                        not existing.get("done"), "Выберите ещё не сыгранную неделю"
                    )
                note = commission.change(s, d, cat, week, stamp)
            else:
                game.action(s, uid, admin, d, cat["players"], week, stamp)
            if d["action"] in ("remove", "leave") and old_room.get("lottery"):
                commission.history(
                    s,
                    stamp,
                    "Автоматически",
                    "Состав участников изменился. Жеребьёвка отменена",
                )
            if d["action"] == "close":
                s.pop("advanceEvent", None)
                target = s.pop("advanceTo", 0)
                if s["stage"] == "season" and s["week"] < target:
                    game.lock(s, stamp)
                    s["advanceTo"] = target
            if d["action"] not in ("queue", "notify", "ready"):
                s["rev"] += 1
        if admin:
            note = note or commission.standard_note(s, old_room, d["action"], d)
            if note:
                handle = self.username(uid)
                who = (
                    "Автоматически"
                    if uid is None
                    else "@" + handle
                    if handle
                    else "Комиссионер"
                )
                commission.history(s, stamp, who, note)
        if d["action"] == "waivers" and self.waiver_chat:
            waiver_chat.enqueue(s, cat["players"], self.waiver_chat)
        self.put(code, s)
        return code

    def tick(self, stamp):
        for code, s in list(self.rooms.items()):
            if game.turn_due(s, stamp):
                copy = json.loads(json.dumps(s))
                if game.tick(copy, self.catalogs[s["season"]]["players"], stamp):
                    self.put(code, copy)
                    yield code

    def view(
        self,
        uid,
        admin,
        code,
        cached=0,
        forecast_id=None,
        cached_badges=None,
        power_stamp=None,
        draft_link=None,
    ):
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
        if not code and draft_link:
            # Resolve only among this user's rooms. The link isn't an invitation.
            code = next(
                (
                    room["code"]
                    for room in rooms
                    if self.rooms[room["code"]].get("draftLink") == draft_link
                ),
                "",
            )
        s = self.rooms.get(code)
        if not s or (not admin and game.seat(s, uid) < 0):
            s = None
        cat = self.catalogs[s["season"]] if s else self.current()
        data = dict(
            admin=admin, rooms=rooms, now=now(), room=None, watch=self.favorites(uid)
        )
        if not cat:
            return data
        data.update(season=cat["season"], current=cat["current"], stamp=cat["stamp"])
        if cached != cat["stamp"]:
            data["players"] = list(cat["players"].values())
        info = self.forecast(cat, s["week"] if s else min(18, max(1, cat["current"])))
        if info["version"] != forecast_id:
            data["scout"] = info
        if not s:
            return data
        me = game.seat(s, uid)
        tokens = dict(
            self.db.execute("SELECT owner,token FROM avatars WHERE code=?", (code,))
        )
        known = (
            set(k for k in cached_badges[:16] if isinstance(k, str))
            if isinstance(cached_badges, list)
            else set()
        )
        data["badges"] = {
            token: self.db.execute(
                "SELECT photo FROM avatars WHERE token=?", (token,)
            ).fetchone()[0]
            for token in tokens.values()
            if token not in known
        }
        key = f"{code}:{len(s['results'])}"
        if key != power_stamp:
            data.update(power=analytics.power_rankings(s), powerStamp=key)
        members = [
            dict(
                name=t["name"],
                badge=tokens.get(t["uid"]),
                roster=t["roster"],
                budget=t.get("budget", 100),
                bot=bool(t.get("bot")),
                ready=bool(t.get("ready")),
                username=self.username(t["uid"]) if not t.get("bot") else None,
                bye=game.on_bye(s, i),
                block=t.get("block", {}) if game.is_contender(s, i) else {},
            )
            for i, t in enumerate(s["members"])
        ]
        private = (
            {k: s["members"][me][k] for k in ("claim", "queue", "notify")}
            if me >= 0
            else {}
        )
        private["bids"] = game.claims(s["members"][me]) if me >= 0 else []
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
            outlook=analytics.outlook(s, feed, info, game.pairs(s), cat["players"])
            if s["stage"] == "season"
            else [],
        )
        data["room"].pop("waiverHistory", None)
        data["room"].pop("waiverPosts", None)
        data["room"]["waiverChatReady"] = bool(self.waiver_chat)
        data["room"].pop("predecessor", None)
        data["room"].pop("turnClock", None)
        data["room"].pop("savedTurn", None)
        data["room"].pop("draftLink", None)
        data["room"].pop("draftPost", None)
        if admin:
            data["room"]["draftChatReady"] = bool(self.draft_chat)
        if s["stage"] == "draft":
            data["room"]["pickClock"] = draft_clock.view(s, data["now"])
        data["room"]["trading"] = game.trading(s)
        if admin:
            data["room"]["bidCount"] = sum(len(game.claims(t)) for t in s["members"])
        else:
            data["room"].pop("audit", None)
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
        self.auto = os.getenv("FANTASY_AUTO_ADVANCE", "1").strip().lower() not in (
            "0",
            "no",
            "false",
            "off",
        )
        self.wakeup = asyncio.Event()
        self.quick_until = 0
        self.draft_retry = 0
        self.sending_picks = set()
        self.draft_announcer = draft_chat.Announcer(store, bot)
        self.waiver_announcer = waiver_chat.Announcer(store, bot)

    def lobby_notice(self, s, message, skip=None):
        for i, t in enumerate(s["members"]):
            if i != skip and t["notify"] and not t.get("bot"):
                self.spawn(self.notice(t["uid"], f"🏈 {s['name']} • {message}"))

    def draft_started(self, code):
        s = self.store.rooms[code]
        if not draft_clock.wake_at(draft_clock.night(s), s["startedAt"]):
            self.lobby_notice(s, "Драфт начался. Откройте лигу.", skip=game.turn(s))
        self.notify(code)

    def scheduled_drafts(self, stamp):
        for code, s in list(self.store.rooms.items()):
            at = s.get("draftAt")
            if s["stage"] != "lobby" or not at:
                continue
            if (
                0 < at - stamp <= 900
                and s.get("remindedAt") != at
                and not draft_clock.wake_at(s.get("night"), stamp)
                and not draft_clock.wake_at(s.get("night"), at)
            ):
                self.store.put(code, dict(s, remindedAt=at))
                when = datetime.fromtimestamp(at, MOSCOW).strftime("%d.%m в %H:%M МСК")
                self.lobby_notice(s, f"Драфт скоро начнётся. Старт {when}.")
            if stamp < at - 60:
                continue
            feed = self.store.week(s)
            fresh = feed.get("total") and stamp - feed.get("stamp", 0) < 120
            if not fresh and stamp >= self.draft_retry:
                self.draft_retry = stamp + 60
                self.wakeup.set()
            if stamp < at:
                continue
            if not game.draft_size(s):
                issue = "Ждём участников. Драфт начнётся, когда наберётся нужное число команд."
            elif not fresh:
                issue = "Проверяем расписание на NeonSportz. Старт после подтверждения."
            else:
                try:
                    self.store.change(
                        code, None, True, dict(action="start", rev=s["rev"]), stamp
                    )
                except ValueError as exc:
                    issue = str(exc)
                else:
                    LOG.info("Fantasy: драфт по расписанию · %s", s["name"])
                    self.draft_started(code)
                    continue
            if s.get("draftIssue") != issue:
                self.store.put(code, dict(s, draftIssue=issue))
                LOG.info("Fantasy: драфт %s · %s", s["name"], issue)

    def on_advance(self, text, trusted):
        if not self.auto:
            return
        target = rollover.notice(text)
        current = self.store.current()
        if not target or not current:
            return
        season = current["season"]
        configured = str(getattr(self.settings, "recap_season", "")).strip()
        if configured.isdecimal() and int(configured) != season:
            trusted = False
        for code, s in list(self.store.rooms.items()):
            if (
                s["stage"] != "season"
                or not s.get("autoAdvance", True)
                or s["season"] != season
                or s["week"] >= target
            ):
                continue
            # Discord notices omit season. Only the exact next week from the configured
            # source can supplement a lagging Neon pointer. Persist it across restarts.
            if trusted and target == s["week"] + 1 and not s.get("advanceEvent"):
                self.store.put(code, dict(s, advanceEvent=target))
            self.quick_until = now() + 900
            self.wakeup.set()

    def prepare_advance(self, live):
        if not live:
            return
        season, current = live
        for code, s in list(self.store.rooms.items()):
            if (
                s["stage"] != "season"
                or not s.get("autoAdvance", True)
                or s["season"] != season
                or current < s["week"]
            ):
                continue
            target = max(current, s.get("advanceEvent", 0), s.get("advanceTo", 0))
            if target <= s["week"] or target == s.get("advanceTo"):
                continue
            pending = json.loads(json.dumps(s))
            game.lock(pending, now())
            pending.update(advanceTo=target, rev=s["rev"] + 1)
            self.store.put(code, pending)
            LOG.info(
                "Fantasy S%s W%s: получен Advance, проверяю экспорт", season, s["week"]
            )

    def after_close(self, code):
        self.spawn(self.publish(self.store.rooms[code], "close"))
        self.notify(code)

    def auto_close(self, season, week, live):
        if not live or live[0] != season or live[1] < week:
            return
        for code, s in list(self.store.rooms.items()):
            if (
                (s["season"], s["week"], s["stage"])
                != (
                    season,
                    week,
                    "season",
                )
                or not s.get("advanceTo")
                or not s.get("autoAdvance", True)
            ):
                continue
            reason = rollover.ready(self.store.week(s))
            if reason:
                LOG.info("Fantasy S%s W%s: %s", season, week, reason)
                continue
            try:
                self.store.change(
                    code,
                    None,
                    True,
                    dict(action="close", week=week, rev=s["rev"]),
                    now(),
                )
            except Exception:
                LOG.exception(
                    "Fantasy S%s W%s: не удалось закрыть неделю", season, week
                )
                continue
            updated = self.store.rooms[code]
            LOG.info(
                "Fantasy S%s W%s: итоги подтверждены автоматически · %s",
                season,
                week,
                updated["name"],
            )
            if updated.get("advanceTo"):
                self.pending = True
            self.after_close(code)

    def spawn(self, coro):
        task = asyncio.create_task(coro)
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    async def notice(self, uid, text, draft_link=None):
        try:
            url = os.getenv("FANTASY_URL", "").strip().rstrip("/")
            if draft_link and url.startswith("https://"):
                button = InlineKeyboardButton(
                    text="🏈 Открыть драфт",
                    web_app=WebAppInfo(url=f"{url}/?draft={draft_link}"),
                )
                try:
                    await self.bot.send_message(
                        uid,
                        text,
                        reply_markup=InlineKeyboardMarkup(inline_keyboard=[[button]]),
                    )
                    return True
                except TelegramBadRequest:
                    LOG.warning(
                        "Fantasy: не удалось отправить кнопку, повторяем с /fantasy"
                    )
            await self.bot.send_message(uid, text + "\n/fantasy")
            return True
        except Exception as e:
            LOG.warning("Fantasy notice failed: %s", type(e).__name__)
            return False

    def pick_notice(self, code, stamp):
        s = self.store.rooms[code]
        if s["stage"] != "draft" or not draft_clock.slow(s) or s["deadline"] <= stamp:
            return
        clock = s["turnClock"]
        team = s["members"][game.turn(s)]
        key = (code, clock["serial"])
        if (
            key in self.sending_picks
            or team.get("bot")
            or not team["notify"]
            or clock["sent"] == 2
            or draft_clock.wake_at(clock["night"], stamp)
        ):
            return
        left = draft_clock.remaining(s, stamp)
        level = 2 if left <= 3600 else 1
        if (
            not left
            or level <= clock["sent"]
            or (clock.get("retryLevel") == level and stamp < clock["retryAt"])
        ):
            return
        number = game.pick_index(s) + 1
        due = datetime.fromtimestamp(s["deadline"], MOSCOW).strftime(
            "%d.%m в %H:%M:%S МСК"
        )
        heading = "🏈 Ваш ход" if level == 1 else "⏳ Ваш ход · последний час"
        minutes = (left + 59) // 60
        duration = (f"{minutes // 60} ч " if minutes >= 60 else "") + (
            f"{minutes % 60} мин" if minutes % 60 else ""
        )
        pause = ""
        if clock["night"]:
            start, end = clock["night"]
            pause = f"\nПауза {start // 60:02}:{start % 60:02}–{end // 60:02}:{end % 60:02} МСК."
        message = (
            f"{heading} · пик №{number}\n{s['name']} · {team['name']}\n"
            f"На выбор — {duration.strip()} игрового времени.{pause}\n"
            f"Автопик {due}.\nАвтопик сначала закрывает старт, затем FLEX и запас. Среди подходящих игроков в приоритете ваша очередь."
        )
        self.sending_picks.add(key)
        self.spawn(self.deliver_pick(key, team["uid"], message, level, stamp))

    async def deliver_pick(self, key, uid, message, level, stamp):
        code, serial = key
        try:
            s = self.store.rooms[code]
            if (
                s.get("turnClock", {}).get("serial") != serial
                or not s["deadline"]
                or not s["members"][game.turn(s)]["notify"]
            ):
                return
            delivered = await self.notice(uid, message, s.get("draftLink"))
            # Other actions (including consecutive picks by one owner) can occur
            # while Telegram is answering. Only record delivery on the same pick.
            latest = self.store.rooms[code]
            clock = latest.get("turnClock", {})
            if clock.get("serial") != serial:
                return
            if delivered:
                clock = dict(clock, sent=level, failures=0, retryAt=0)
            else:
                failures = min(clock.get("failures", 0) + 1, 3)
                delay = (60, 300, 900)[failures - 1]
                clock = dict(
                    clock, failures=failures, retryLevel=level, retryAt=stamp + delay
                )
            self.store.put(code, dict(latest, turnClock=clock))
        finally:
            self.sending_picks.discard(key)

    def notify(self, code):
        s = self.store.rooms[code]
        if s["stage"] == "draft" and s["deadline"]:
            if draft_clock.slow(s):
                self.pick_notice(code, now())
                return
            t = s["members"][game.turn(s)]
            if t["notify"]:
                self.spawn(
                    self.notice(
                        t["uid"],
                        f"🏈 {s['name']} • Ваш выбор №{game.pick_index(s) + 1}. Осталось {max(1, s['deadline'] - now())} сек.",
                    )
                )
        elif s["stage"] in ("season", "done"):
            for i, t in enumerate(s["members"]):
                if not t["notify"]:
                    continue
                if s["stage"] == "done":
                    info = "Чемпион — " + s["members"][s["champion"]]["name"]
                elif game.on_bye(s, i):
                    info = f"Неделя {s['week']}. Вы пропускаете первый раунд и уже в полуфинале."
                elif not game.is_contender(s, i):
                    info = f"Неделя {s['week']}. Ваша команда завершила сезон. Сетка ПО доступна в таблице."
                elif s["locked"]:
                    info = f"Неделя {s['week']}. Составы уже закрыты."
                else:
                    info = f"Неделя {s['week']}. Проверьте стартовый состав."
                self.spawn(self.notice(t["uid"], s["name"] + " • " + info))

    async def publish(self, s, event, pid=None, actor=None):
        target = os.getenv("FANTASY_CHAT_ID", "").strip()
        if not target:
            return
        try:
            if event == "close":
                result = s["results"][-1]
                image = await asyncio.to_thread(report.card, s["name"], result)
                await self.bot.send_photo(
                    int(target),
                    BufferedInputFile(image, filename="MEGA-week.png"),
                    caption=f"🏆 {s['name']} · Неделя {result['week']}\n/fantasy",
                )
            elif event == "block":
                p = self.store.catalogs[s["season"]]["players"][pid]
                await self.bot.send_message(
                    int(target),
                    f"🔄 {s['name']} · На обмене\n{p['name']} · {p['pos']} · {p['team']}\n{actor['name']} · {actor['block'][pid] or 'Слушаю предложения'}\n/fantasy",
                )
        except Exception as e:
            LOG.warning("Fantasy publication failed: %s", type(e).__name__)

    def alerts(self, s, before=None, old_catalog=None):
        if s["stage"] == "done":
            return
        pool = self.store.catalogs[s["season"]]["players"]
        for t in s["members"]:
            if not t["notify"]:
                continue
            changes = []
            for pid in self.store.favorites(t["uid"]):
                if pid not in pool:
                    continue
                p = pool[pid]
                if old_catalog and pid in old_catalog["players"]:
                    old = old_catalog["players"][pid]
                    if p["team"] != old["team"]:
                        changes.append(f"{p['name']} → {p['team']}")
                    if p.get("depth") == 1 and old.get("depth") != 1:
                        changes.append(f"{p['name']} теперь {p['pos']}1 по прогнозу")
                    if (p.get("injury") or p.get("ir")) and not (
                        old.get("injury") or old.get("ir")
                    ):
                        changes.append(f"{p['name']} травмирован")
                if before:

                    def holder(room):
                        return next(
                            (m for m in room["members"] if pid in m["roster"]), None
                        )

                    was, owner = holder(before), holder(s)
                    if was and not owner:
                        changes.append(f"{p['name']} теперь свободен")
                    if (
                        owner
                        and pid in owner.get("block", {})
                        and (not was or pid not in was.get("block", {}))
                    ):
                        changes.append(f"{p['name']} выставлен на обмен")
            if changes:
                self.spawn(
                    self.notice(
                        t["uid"], ("⭐ " + s["name"] + "\n" + "\n".join(changes))[:3600]
                    )
                )

    async def warm(self, cat):
        season = cat["season"]
        current = min(18, max(1, cat["current"]))
        for week in range(current, 0, -1):
            saved = self.store.weeks.get(f"{season}/{week}", {})
            if saved.get("offense") and saved.get("done") == saved.get("total"):
                continue
            if now() - saved.get("stamp", 0) < 480 and "offense" in saved:
                continue
            try:
                self.store.update_week(season, week, await self.feed.week(season, week))
            except Exception:
                LOG.warning("Недоступна статистика для прогнозов S%s W%s", season, week)
                break

    def draft_tick(self, stamp):
        self.scheduled_drafts(stamp)
        for code in self.store.tick(stamp):
            self.notify(code)
        # Also covers reboots, turning on DMs mid-pick and the end of quiet hours.
        for code in self.store.rooms:
            self.pick_notice(code, stamp)
            self.draft_announcer.check(code, stamp, self.spawn)
            self.waiver_announcer.check(code, stamp, self.spawn)

    async def timer(self):
        while True:
            try:
                self.draft_tick(now())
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
            live = None
            if self.auto and any(
                r["stage"] == "season" and r.get("autoAdvance", True)
                for r in self.store.rooms.values()
            ):
                try:
                    live = rollover.position(await self.feed.get())
                    self.prepare_advance(live)
                except Exception:
                    LOG.warning(
                        "Fantasy: не удалось проверить текущую неделю на NeonSportz",
                        exc_info=True,
                    )
                    live = None
            # Fetch the incoming slate first so that a late import cannot briefly
            # open an already played week or prompt its managers to change lineups.
            if live:
                targets.update(
                    (r["season"], r["week"] + 1)
                    for r in self.store.rooms.values()
                    if r["stage"] == "season"
                    and r["season"] == live[0]
                    and r.get("advanceTo") == r["week"] + 1
                    and r["week"] < r["end"]
                )
            for season, week in sorted(targets, reverse=True):
                try:
                    self.store.update_week(
                        season, week, await self.feed.week(season, week)
                    )
                    self.auto_close(season, week, live)
                except Exception:
                    LOG.exception("Neon week sync")
                    errors.append("Неделя не обновилась")
            if (
                refresh
                or not current
                or now() - current["stamp"] > 3600
                or not any("depth" in p for p in current["players"].values())
            ):
                try:
                    new = await self.feed.catalog()
                    self.store.catalog(new)
                    if current and current["season"] == new["season"]:
                        for s in self.store.rooms.values():
                            if s["season"] == new["season"]:
                                self.alerts(s, old_catalog=current)
                except Exception:
                    LOG.exception("Neon roster sync")
                    errors.append("Не удалось обновить игроков")
            self.error = " • ".join(set(errors))
            if self.store.current():
                await self.warm(self.store.current())
        finally:
            self.syncing = False
            if self.pending:
                self.pending = False
                self.spawn(self.sync())

    async def worker(self):
        while True:
            self.wakeup.clear()
            try:
                await self.sync()
            except Exception:
                LOG.exception("Fantasy: ошибка фонового обновления")
            waiting = self.auto and (
                now() < self.quick_until
                or any(
                    s.get("advanceEvent") or s.get("advanceTo")
                    for s in self.store.rooms.values()
                    if s["stage"] == "season" and s.get("autoAdvance", True)
                )
            )
            try:
                await asyncio.wait_for(
                    self.wakeup.wait(),
                    60 if waiting or not self.store.current() else 600,
                )
            except asyncio.TimeoutError:
                pass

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
        user, issued = verified_user(
            self.settings.bot_token, request.headers.get("X-Telegram", "")
        )
        uid = user.id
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
            upload = request.path == "/avatar"
            if upload:
                request = request.clone(client_max_size=168 * 1024)
            d = await request.json()
            a = d["action"]
            if upload != (a == "avatar"):
                raise web.HTTPBadRequest(text="Неверный запрос")
            if admin or any(
                game.seat(room, uid) >= 0 for room in self.store.rooms.values()
            ):
                self.store.remember(user, issued)
            code = str(d.get("code", "")).strip().upper()
            if a == "profile":
                return web.json_response(await self.profile(uid, d))
            if a == "waiverReport":
                return web.json_response(
                    self.store.waiver_report(code, uid, admin),
                    headers={"Cache-Control": "no-store"},
                )
            if a == "records":
                room = self.store.rooms.get(code)
                game.check(room and (admin or game.seat(room, uid) >= 0))
                return web.json_response(
                    self.store.history(room), headers={"Cache-Control": "no-store"}
                )
            if a == "avatar":
                room = self.store.rooms.get(code)
                game.check(
                    room
                    and game.seat(room, uid) >= 0
                    and "team" not in d
                    and "uid" not in d,
                    "Только для своей команды",
                )
                photo = d["photo"]
                if photo is not None:
                    game.check(
                        (uid, "avatar") not in self.busy, "Загрузка уже началась"
                    )
                    self.busy.add((uid, "avatar"))
                    try:
                        photo = await asyncio.to_thread(avatars.thumbnail, photo)
                    finally:
                        self.busy.discard((uid, "avatar"))
                self.store.set_avatar(code, uid, photo)
            elif a == "watch":
                self.store.toggle(uid, d["id"], int(d["season"]))
            elif a == "sync":
                game.check(admin)
                game.check(
                    stamp - getattr(self, "manual", 0) >= 60,
                    "Обновление доступно раз в минуту",
                )
                self.manual = stamp
                self.spawn(self.sync(True))
            elif a != "state":
                before = self.store.rooms.get(code)
                code = self.store.change(code, uid, admin, d, stamp)
                if a == "join":
                    self.store.remember(user, issued)
                after = self.store.rooms[code]
                if a == "waivers":
                    self.waiver_announcer.check(code, stamp, self.spawn)
                if a in ("waivers", "accept", "block"):
                    self.alerts(after, before=before)
                if a == "close":
                    self.after_close(code)
                if a == "block" and not d.get("remove"):
                    i = game.seat(after, uid)
                    if d["id"] not in before["members"][i].get("block", {}):
                        self.spawn(self.publish(after, a, d["id"], after["members"][i]))
                if a == "start":
                    self.draft_started(code)
                if a in ("forcePick", "commissionPick") and after["stage"] == "season":
                    self.notify(code)
                if a == "advanceMode" and self.auto and after["autoAdvance"]:
                    self.wakeup.set()
                if a in ("pick", "resume"):
                    self.notify(code)
                if a in ("create", "close", "format"):
                    self.spawn(self.sync())
            data = self.store.view(
                uid,
                admin,
                code,
                d.get("cached"),
                d.get("forecast_id"),
                d.get("badges"),
                d.get("powerStamp"),
                draft_link=d.get("draftLink") if a == "state" else None,
            )
            room = data["room"]
            if room and self.auto and room.get("advanceTo"):
                room["waitingFor"] = rollover.ready(room["feed"])
            return web.json_response(
                dict(
                    data,
                    error=self.error,
                    syncing=self.syncing,
                    autoAvailable=self.auto,
                    autoAdvance=self.auto
                    and (not room or room.get("autoAdvance", True)),
                ),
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


SERVER = web.AppKey("fantasy_server", Server)


def make_app(server):
    app = web.Application(client_max_size=8192)
    app[SERVER] = server
    app.router.add_get("/", static)
    app.router.add_get("/health", health)
    app.router.add_post("/api", server.api)
    app.router.add_post("/avatar", server.api)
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
