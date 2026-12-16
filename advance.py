"""Match a Discord advance to a full, same-season MEGA schedule."""
import asyncio
import re

import aiohttp

from recap import GameEvent
from teams_map import TEAMS

LEAGUE = "https://neonsportz.com/api/leagues/MEGA/"
_WEEK = re.compile(r"(?:pre-([1-4])|([1-9]|1[0-8]))$")
_NOTICE = re.compile(
    r"^week\s+advanced\s*(?:→|->|:|to)\s*(?:(pre[ -]?season)\s+(?:week\s*)?|week\s*)(\d+)\b",
    re.I,
)


class ScheduleError(Exception):
    pass


def advance_week(raw):
    title = raw.strip().split("\n", 1)[0].strip("*# [")
    m = _NOTICE.match(title.replace("**", ""))
    if m:
        week = ("pre-" if m[1] else "") + m[2]
        if _WEEK.fullmatch(week):
            return week
    return None


def order(week):
    if not week:
        return 0
    return int(week[4:]) - 5 if week.startswith("pre-") else int(week) if week.isdigit() else 0


def schedule_params(league, week, season):
    match = _WEEK.fullmatch(week)
    if not match:
        raise ScheduleError("Для автозагрузки укажи 1–18 или pre-1 … pre-4.")
    stage, index = (0, int(match[1])-1) if match[1] else (1, int(match[2])-1)
    live_season, live_stage, live_week = (int(league[k]) for k in ("season", "stage", "week"))
    # MEGA's RECAP_SEASON=2 is seasonIndex=1. The next round's fixtures
    # are often available before the site advances its current-week pointer.
    numbered = season.isdecimal() and int(season) > 0
    if numbered and live_season != int(season) - 1:
        raise ScheduleError(f"На NeonSportz сезон {live_season + 1}, в RECAP_SEASON указан {season}.")
    if live_stage not in (0, 1) or (live_stage, live_week) > (stage, index):
        raise ScheduleError("На NeonSportz этот этап уже прошёл. Проверь неделю и сезон.")
    if not numbered and (live_stage, live_week) != (stage, index):
        raise ScheduleError("Неделя на NeonSportz ещё не совпадает. Укажи номер сезона в RECAP_SEASON.")
    return dict(seasonIndex=live_season, stageIndex=stage, weekIndex=index, size=100)


def parse_games(data, params, week):
    rows = data["results"]
    if data.get("next") or len(rows) != int(data["count"]):
        raise ScheduleError("NeonSportz вернул только часть списка.")
    games, used = [], set()
    for row in rows:
        if row.get("is_superseded"):
            continue
        if any(int(row[k]) != params[k] for k in ("seasonIndex", "stageIndex", "weekIndex")):
            raise ScheduleError("В ответе NeonSportz есть матчи другого этапа.")
        pair = [row[side + "Team"]["abbrName"].upper() for side in ("away", "home")]
        pair = ["AZ" if a == "ARI" else a for a in pair]
        if len(set(pair)) != 2 or any(a not in TEAMS or a in used for a in pair):
            raise ScheduleError("В расписании неизвестная или повторяющаяся команда.")
        used.update(pair)
        games.append(GameEvent(week, *pair, None, None))
    # A full MEGA week has up to 16 games, with byes in the regular season.
    if len(games) < 12:
        raise ScheduleError(f"На NeonSportz пока только {len(games)} матчей. Проверь полноту импорта.")
    return games


async def load_schedule(week, season):
    if not _WEEK.fullmatch(week):
        raise ScheduleError("Укажи 1–18 или pre-1 … pre-4. Для плей-офф пришли пары вручную.")
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=15)) as session:
            async with session.get(LEAGUE) as response:
                response.raise_for_status()
                params = schedule_params(await response.json(), week, season)
            # No completed=false filter: a late advance must include every game.
            async with session.get(LEAGUE + "games/", params=params) as response:
                response.raise_for_status()
                return parse_games(await response.json(), params, week)
    except aiohttp.ClientResponseError as exc:
        raise ScheduleError(f"NeonSportz вернул HTTP {exc.status}.") from exc
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, TypeError, KeyError, AttributeError) as exc:
        raise ScheduleError(f"Не удалось прочитать расписание NeonSportz ({type(exc).__name__}).") from exc
