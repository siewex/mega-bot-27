"""NeonSportz MEGA. Only public, trimmed football data crosses this boundary."""

import asyncio
import json
import logging
import time
from collections import defaultdict
from decimal import Decimal
from pathlib import Path

import aiohttp

ROOT = "https://neonsportz.com/api/leagues/MEGA/"
POSITIONS = {"QB": "QB", "HB": "RB", "WR": "WR", "TE": "TE"}
METRICS = [
    "passYds",
    "passTDs",
    "passInts",
    "rushAtt",
    "rushYds",
    "rushTDs",
    "recCatches",
    "recYds",
    "recTDs",
]
TOTALS = [
    "passTotalYds",
    "passTotalTDs",
    "passTotalInts",
    "rushTotalAtt",
    "rushTotalYds",
    "rushTotalTDs",
    "recTotalCatches",
    "recTotalYds",
    "recTotalTDs",
]
PHOTOS = json.loads(Path(__file__).with_name("photos.json").read_text("utf8"))


def line(row, aggregate=False):
    return [int(row.get(k) or 0) for k in (TOTALS if aggregate else METRICS)]


def workload(row):
    """Observable actions only. Madden does not export the coach's lineup."""
    pos = POSITIONS[row["player__position"]]
    if pos == "QB":
        return int(row.get("passTotalAtt") or 0)
    catches = int(row.get("recTotalCatches") or 0)
    if pos == "RB":
        return catches + int(row.get("rushTotalAtt") or 0)
    return catches


def project_depth(pool, season_usage, recent_usage):
    """Calculate before any fantasy filters, retaining original ADR order."""
    groups = defaultdict(list)
    for pid, p in pool.items():
        key = pid, p["team"]
        p["volume"] = season_usage.get(key, 0)
        p["volume3"] = None if recent_usage is None else recent_usage.get(key, 0)
        p["depth"] = None
        if not (p["injury"] or p["ir"] or p["suspended"]):
            groups[p["team"], p["pos"]].append(p)
    for group in groups.values():
        group.sort(
            key=lambda p: (
                -(p["volume3"] or 0),
                -p["volume"],
                -(p["ovr"] or 0),
                p["name"],
                p["id"],
            )
        )
        for i, p in enumerate(group, 1):
            p["depth"] = i


class Feed:
    def __init__(self, client):
        self.client = client
        self.limit = asyncio.Semaphore(2)
        self.schedules = {}
        self.history_lock = asyncio.Lock()

    async def get(self, path="", **params):
        async with self.limit:
            for attempt in range(3):
                try:
                    async with self.client.get(
                        ROOT + path,
                        params=params,
                        timeout=aiohttp.ClientTimeout(total=25),
                    ) as res:
                        res.raise_for_status()
                        return await res.json()
                except (aiohttp.ClientError, asyncio.TimeoutError):
                    if attempt == 2:
                        raise
                    await asyncio.sleep(2**attempt)

    async def rows(self, path, **params):
        for attempt in range(2):
            rows = {}
            for page in range(1, 41):
                data = await self.get(path, size=100, page=page, **params)
                for r in data["results"]:
                    key = (
                        (r["player__rosterId"], r["team__abbrName"])
                        if path == "stats/player/"
                        else r.get("rosterId", r.get("pk"))
                    )
                    rows[key] = r
                if not data["next"]:
                    if len(rows) == data["count"]:
                        return list(rows.values())
                    break
            await asyncio.sleep(1)
        raise ValueError(f"Неполная выдача {path}: {len(rows)} из {data['count']}")

    async def stat_groups(self, season, **weeks):
        return await asyncio.gather(
            *(
                self.rows(
                    "stats/player/",
                    seasonIndex=season,
                    stageIndex=1,
                    player__position=pos,
                    ordering="-fantasy_points",
                    **weeks,
                )
                for pos in POSITIONS
            )
        )

    async def stats(self, season, ids=None, usage=None, lines=None, **weeks):
        total = {}
        splits = set()
        if season < 0:
            return total
        groups = await self.stat_groups(season, **weeks)
        for group in groups:
            for r in group:
                key = str(r["player__rosterId"])
                if lines is not None:
                    lines.setdefault(key, []).append(
                        (
                            r["team__abbrName"],
                            POSITIONS[r["player__position"]],
                            workload(r),
                        )
                    )
                if usage is not None:
                    usage[key, r["team__abbrName"]] = workload(r)
                if key in total:
                    splits.add(key)
                points, games, _ = total.get(key, (0, 0, []))
                total[key] = (
                    points + int(Decimal(str(r["fantasy_points"])) * 100),
                    games + int(r["gamesPlayed"]),
                    line(r, True),
                )
        # A trade can mirror earlier games under BOTH teams on Neon.
        for key in splits:
            if ids is None:
                # Only one stat line per player is eligible in a single week.
                values = {
                    int(Decimal(r["fantasy_points"]) * 100)
                    for group in groups
                    for r in group
                    if str(r["player__rosterId"]) == key
                }
                if len(values) != 1:
                    raise ValueError(f"Конфликт недельной статистики {key}")
                total[key] = (values.pop(), 1, [])
            elif key in ids:
                data = await self.profile(ids[key], season + 1, include_games=False)
                if not data:
                    raise ValueError("Нет разбивки по неделям")
                total[key] = (
                    sum(x["pts"] for x in data),
                    len(data),
                    list(map(sum, zip(*(x["stats"] for x in data)))),
                )
        return total

    async def schedule(self, season):
        async with self.history_lock:
            stamp, saved = self.schedules.get(season, (0, {}))
            if time.time() - stamp < 1800:
                return saved
            matches = {}
            try:
                games = await self.rows(
                    "games/", seasonIndex=season - 1, stageIndex=1, completed="true"
                )
                for g in games:
                    if not g["is_superseded"]:
                        matches[g["pk"]] = (
                            g["homeTeam"]["abbrName"],
                            g["awayTeam"]["abbrName"],
                            g["homeScore"],
                            g["awayScore"],
                        )
            except (
                ValueError,
                KeyError,
                TypeError,
                aiohttp.ClientError,
                asyncio.TimeoutError,
            ):
                return saved
            self.schedules[season] = time.time(), matches
            return matches

    async def profile(self, player, season, include_games=True):
        data = await self.get(
            "stats/player/weekly/",
            size=100,
            player=player,
            seasonIndex=season - 1,
            stageIndex=1,
            game_is_superseded="false",
        )
        if data["next"]:
            raise ValueError("Неполная статистика")
        games = await self.schedule(season) if include_games and data["results"] else {}
        return merge_weeks(data["results"], games)

    async def catalog(self):
        league = await self.get()
        season = int(league["season"])
        groups = await asyncio.gather(
            *(
                self.rows(
                    "players/",
                    position=pos,
                    ordering="rosterId",
                    isActive="true",
                    isFreeAgent="false",
                )
                for pos in POSITIONS
            )
        )
        ids = {str(r["rosterId"]): r["id"] for group in groups for r in group}
        last = await self.stats(season - 1, ids, weekIndex__lt=18)
        season_usage = {}
        active = {}
        recent_usage = None
        if league["stage"] == 1:
            week = min(int(league["week"]), 17)
            active = await self.stats(season, ids, usage=season_usage, weekIndex__lt=18)
            if week < 3:
                recent_usage = season_usage
            else:
                try:
                    window = await self.stat_groups(
                        season, weekIndex__gte=week - 2, weekIndex__lt=week + 1
                    )
                    recent_usage = {
                        (str(r["player__rosterId"]), r["team__abbrName"]): workload(r)
                        for group in window
                        for r in group
                    }
                except (
                    ValueError,
                    KeyError,
                    TypeError,
                    aiohttp.ClientError,
                    asyncio.TimeoutError,
                ):
                    logging.getLogger(__name__).warning(
                        "Деп-чарт рассчитан по сезону: нет данных за три недели"
                    )
        pool = {}
        for group in groups:
            for r in group:
                if (
                    not r["team"]
                    or r["isRetired"]
                    or r["isFreeAgent"]
                    or r["isOnPracticeSquad"]
                ):
                    continue
                key = str(r["rosterId"])
                pts, games, stats = last.get(key, (None, 0, []))
                current, played, recent = active.get(key, (None, 0, []))
                pos = POSITIONS[r["position"]]
                ratings = [
                    "speed",
                    "accel",
                    "agility",
                    "strength",
                    "aware",
                    "stamina",
                ] + (
                    ["throwPower", "throwAccShort", "throwAccMid", "throwAccDeep"]
                    if pos == "QB"
                    else ["carry", "breakTackle", "jukeMove", "catch"]
                    if pos == "RB"
                    else ["catch", "cIT", "release", "jump"]
                )
                pool[key] = dict(
                    id=key,
                    name=r["fullName"],
                    team=r["team"]["abbrName"],
                    clubName=r["team"].get("displayName"),
                    city=r["team"].get("cityName"),
                    division=r["team"].get("divName"),
                    pro=r.get("yearsPro"),
                    ir=bool(r.get("isOnIR")),
                    suspended=bool(r.get("active_suspensions_count")),
                    pos=POSITIONS[r["position"]],
                    neon=r["id"],
                    stats=stats,
                    current=current,
                    played=played,
                    recent=recent,
                    photo=PHOTOS.get(pos + " " + r["fullName"]),
                    age=r["age"],
                    no=r["jerseyNum"],
                    ovr=r["playerBestOvr"],
                    ratings=[r.get(k + "Rating") for k in ratings],
                    pts=pts,
                    games=games,
                    injury=r.get("injuryLength") or 0,
                )
        if len(pool) < 192 or (season and not any(p["games"] for p in pool.values())):
            raise ValueError("Недостаточно данных для драфта")
        project_depth(pool, season_usage, recent_usage)
        return dict(
            season=season + 1,
            current=league["week"] + 1 if league["stage"] == 1 else 0,
            stamp=int(time.time()),
            players=rank(pool),
        )

    async def week(self, season, week):
        filters = dict(seasonIndex=season - 1, stageIndex=1, weekIndex=week - 1)
        games = [
            g for g in await self.rows("games/", **filters) if not g["is_superseded"]
        ]
        done = (
            [
                g
                for g in await self.rows("games/", **filters, completed="true")
                if not g["is_superseded"]
            ]
            if games
            else []
        )
        ids = {g["pk"] for g in games}
        if any(
            any(int(g[key]) != value for key, value in filters.items())
            for g in games + done
        ):
            raise ValueError("NeonSportz вернул матчи другого этапа")
        if not all(g["pk"] in ids for g in done):
            raise ValueError("Расписание меняется")
        lines = {}
        stats = (
            await self.stats(season - 1, weekIndex=week - 1, lines=lines)
            if done
            else {}
        )
        finished = {g[k]["abbrName"] for g in done for k in ("awayTeam", "homeTeam")}
        offense = {}
        for pid, rows in lines.items():
            teams = [x for x in rows if x[0] in finished]
            if len(teams) != 1:
                continue
            club, pos, usage = teams[0]
            offense.setdefault(club, {}).setdefault(pos, 0)
            offense[club][pos] += stats[pid][0]
        opponents = {}
        for g in games:
            home, away = g["homeTeam"]["abbrName"], g["awayTeam"]["abbrName"]
            opponents[home] = "vs " + away
            opponents[away] = "@ " + home
        return dict(
            done=len(done),
            total=len(games),
            opponents=opponents,
            finished=sorted(finished),
            offense=offense,
            touches={pid: rows[0][2] for pid, rows in lines.items() if len(rows) == 1},
            scores={k: v[0] for k, v in stats.items()},
            stamp=int(time.time()),
        )


def merge_weeks(rows, games=None):
    result = {}
    for r in rows:
        week = r["weekIndex"]
        if not 0 <= week < 18 or r.get("game_is_superseded"):
            continue
        pts = int(Decimal(r["fantasy_points"]) * 100)
        if week in result and result[week]["pts"] != pts:
            raise ValueError(f"Расхождение очков за неделю {week + 1}")
        value = dict(week=week + 1, pts=pts, stats=line(r))
        match = (games or {}).get(r.get("game"))
        if match:
            home, away, h, a = match
            club = r["team"]["abbrName"]
            if club == home:
                value.update(opp="vs " + away, score=f"{h}:{a}")
            elif club == away:
                value.update(opp="@ " + home, score=f"{a}:{h}")
        if week not in result or "opp" in value:
            result[week] = value
    return [result[i] for i in sorted(result)]


def rank(pool):
    ranked = sorted(
        pool.values(),
        key=lambda p: (
            not p["games"],
            -(p["pts"] or 0),
            p["games"],
            p["name"],
            p["id"],
        ),
    )
    for i, p in enumerate(ranked, 1):
        p["adr"] = i if p["games"] else None
    return {p["id"]: p for p in ranked}
