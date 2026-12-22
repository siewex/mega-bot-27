"""Madden advances are one-based here. Neon season/week indices start at zero."""

import re

from advance import advance_week

_PLAYOFFS = re.compile(
    r"^week\s+advanced\s*(?:→|->|:|to)\s*"
    r"(?:wild[ -]?card|playoffs?(?:\s*week\s*\d+)?|week\s*19)\b",
    re.I,
)


def notice(text):
    week = advance_week(text)
    if week and week.isdigit():
        return int(week)
    title = text.strip().split("\n", 1)[0].strip("*# [").replace("**", "")
    if _PLAYOFFS.match(title):
        return 19  # Fantasy always ends during Madden's regular season.
    return None


def position(league):
    season, stage, index = (int(league[k]) for k in ("season", "stage", "week"))
    if season < 0:
        return None
    if stage == 1 and 0 <= index <= 22:
        return season + 1, min(index + 1, 19)
    if stage == 2:
        return season + 1, 19
    return None


def ready(feed):
    # A full MEGA schedule has 12–16 games, including weeks with byes.
    total = feed.get("total", 0)
    if not 12 <= total <= 16 or total < feed.get("expectedTotal", 0):
        return "расписание загружено не полностью"
    if feed.get("done") != total:
        return "не все матчи завершены"
    clubs = set(feed.get("opponents", {}))
    if len(clubs) != total * 2 or set(feed.get("finished", [])) != clubs:
        return "не совпадают участники и результаты матчей"
    offense = feed.get("offense", {})
    if not feed.get("scores") or not all(offense.get(team) for team in clubs):
        return "ждём статистику всех сыгравших клубов"
    if not {"QB", "RB", "WR", "TE"}.issubset(
        {p for team in clubs for p in offense[team]}
    ):
        return "ждём статистику по всем позициям"
    return None
