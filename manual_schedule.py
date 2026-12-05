"""Validate explicitly supplied schedules without relying on Discord headings."""
import re

from recap import parse_weekly_board


def parse_manual_schedule(week: str, raw: str):
    week = week.lower()
    if not re.fullmatch(r"(?:[1-9]|1\d|2[0-3]|pre-[1-4])", week):
        raise ValueError("Укажи неделю от 1 до 23 или pre-1 … pre-4 для предсезонки.")
    lines = []
    for line in raw.splitlines():
        line = line.strip().replace('**', '')
        line = re.sub(r"^(?:[•*-]\s+|\d+[.)]\s+)", "", line)
        lines.append(line.split('·', 1)[0].strip())
    _, games = parse_weekly_board('\n'.join(lines))
    if not games:
        raise ValueError("Не нашёл матчей. Вставь список вида SF @ HOU — каждый матч с новой строки.")
    if any(g.is_completed for g in games):
        raise ValueError("В списке есть сыгранные матчи со счётом. Для расписания пришли пары команд без счёта.")
    matchups = {}
    teams = set()
    for game in games:
        key = (game.away, game.home)
        if key in matchups:
            continue
        if game.away == game.home or game.away in teams or game.home in teams:
            raise ValueError("Одна команда указана в нескольких матчах. Проверь список.")
        game.week = week
        matchups[key] = game
        teams.update(key)
    for line in lines:
        if '@' in line and not line.startswith(('http', '[')):
            _, parsed = parse_weekly_board(line)
            if not parsed:
                raise ValueError(f"Не удалось разобрать пару команд: {line[:100]}")
    return week, list(matchups.values())
