"""Fantasy forecasts, never part of scoring. Points use integer hundredths."""

from collections import defaultdict
from math import erf, sqrt
from statistics import mean, pstdev

from . import playoffs

POSITIONS = ("QB", "RB", "WR", "TE")


def power_rankings(s):
    """Weekly all-play strength. Never consider partial results or playoff byes."""
    history = []
    n = s["n"]
    wins = [0] * n
    points = [0] * n
    all_play = [[] for _ in range(n)]
    previous = {}
    for week in s["results"]:
        if week["week"] >= playoffs.first(s):
            break
        scores = week["points"]
        for a, b in week["pairs"]:
            wins[a] += (scores[a] > scores[b]) + 0.5 * (scores[a] == scores[b])
            wins[b] += (scores[b] > scores[a]) + 0.5 * (scores[a] == scores[b])
        rows = []
        for i, value in enumerate(scores):
            points[i] += value
            beaten = sum(
                (value > x) + 0.5 * (value == x) for j, x in enumerate(scores) if i != j
            )
            games = all_play[i]
            games.append(beaten / (n - 1))
            field = mean(games)
            recent = games[-3:]
            form = sum(w * x for w, x in enumerate(recent, 1)) / sum(
                range(1, len(recent) + 1)
            )
            record = wins[i] / len(games)
            rating = round(50 * field + 30 * form + 20 * record, 1)
            rows.append(
                dict(
                    team=i,
                    score=rating,
                    field=round(100 * field, 1),
                    form=round(100 * form, 1),
                    record=round(100 * record, 1),
                    avg=round(points[i] / len(games)),
                )
            )
        rows.sort(key=lambda t: (-t["score"], -points[t["team"]]))
        last_key = None
        for idx, row in enumerate(rows, 1):
            i = row["team"]
            key = (row["score"], points[i])
            if key != last_key:
                rank = idx
                last_key = key
            row.update(rank=rank, move=previous[i] - rank if i in previous else None)
            previous[i] = rank
        history.append(dict(week=week["week"], rows=rows))
    return history


def scout(pool, past, week, schedule):
    # Only earlier weeks are passed in. Missing stats on a whole offense are unknown.
    allowed = {pos: defaultdict(list) for pos in POSITIONS}
    appearances = defaultdict(list)
    for games in past:
        for club, totals in games.get("offense", {}).items():
            opponent = games.get("opponents", {}).get(club, "").split()
            if opponent:
                for pos in POSITIONS:
                    allowed[pos][opponent[-1]].append(totals.get(pos, 0))
        for pid, pts in games.get("scores", {}).items():
            appearances[pid].append((pts, games.get("touches", {}).get(pid)))
    ranks = {}
    factors = {}
    for pos, breakdown in allowed.items():
        means = {club: mean(values) for club, values in breakdown.items()}
        baseline = mean(means.values()) if means else 0
        ranks[pos] = {}
        factors[pos] = {}
        for club, value in sorted(means.items(), key=lambda x: x[1]):
            n = len(breakdown[club])
            ranks[pos][club] = dict(
                rank=1 + sum(other < value for other in means.values()),
                avg=round(value),
                games=n,
            )
            ratio = value / baseline if baseline > 0 else 1
            factors[pos][club] = 1 + max(-0.25, min(0.25, (ratio - 1) * n / (n + 5)))
    forecast = {}
    for pid, p in pool.items():
        if p.get("inactive"):
            continue
        pos, club = p["pos"], p.get("team")
        opponent = schedule.get(club, "").split()
        matchup = opponent[-1] if opponent else None
        series = appearances[pid]
        pts = [x[0] for x in series]
        prior = (p.get("pts") or 0) / p["games"] if p.get("games") else None
        status = (
            "out"
            if any(p.get(x) for x in ("injury", "ir", "suspended"))
            else "bye"
            if schedule and not matchup
            else "ok"
        )
        base = None
        if pts:
            # Three pseudo-games at the previous season average smooth sparse starts.
            typical = (
                (sum(pts) + prior * 3) / (len(pts) + 3)
                if prior is not None
                else mean(pts)
            )
            base = 0.6 * typical + 0.4 * mean(pts[-3:])
            vol = [x[1] for x in series if x[1] is not None]
            if len(vol) >= 4 and mean(vol) > 0:
                base *= max(0.85, min(1.15, 1 + 0.3 * (mean(vol[-3:]) / mean(vol) - 1)))
        elif prior is not None:
            base = prior
        role = p.get("depth") or 1
        if base is not None and not pts and role > 1:
            base *= 0.5 if pos == "QB" else 0.85
        projection = (
            round(base * factors.get(pos, {}).get(matchup, 1))
            if base is not None
            else None
        )
        forecast[pid] = [
            0 if status != "ok" else projection,
            round(pstdev(pts)) if len(pts) >= 2 else None,
            pts[-3:],
            status,
        ]
    return dict(
        week=week,
        ranks=ranks,
        estimates=forecast,
        opponents=schedule,
        samples=len(past),
    )


def outlook(s, feed, info, matches, pool):
    fixed = set(feed.get("finished", []))
    result = []
    for t in s["members"]:
        predicted = variance = missing = 0
        for pid in t["roster"][:7]:
            points, dev, _, status = info["estimates"].get(pid, [None, None, [], "ok"])
            if pool[pid].get("team") in fixed or pid in feed.get("scores", {}):
                predicted += feed.get("scores", {}).get(pid, 0)
            elif points is None:
                missing += 1
            elif status == "ok":
                predicted += points
                variance += max(450, dev or 800) ** 2
        result.append(
            dict(points=predicted, variance=variance, missing=missing, chance=None)
        )
    for a, b in matches:
        left, right = result[a], result[b]
        variance = left["variance"] + right["variance"]
        if variance and not (left["missing"] or right["missing"]):
            prob = 0.5 * (
                1 + erf((left["points"] - right["points"]) / sqrt(2 * variance))
            )
            left["chance"] = min(99, max(1, round(100 * prob)))
            right["chance"] = 100 - left["chance"]
    return result


def fmt(x):
    return f"{x / 100:.2f}".replace(".", ",")


def report(s, result, pool):
    names = [t["name"] for t in s["members"]]
    pts = result["points"]
    ids = [i for pair in result["pairs"] for i in pair]
    leader = max(ids, key=pts.__getitem__)
    top = max(
        (pid for i in ids for pid in result["lineups"][i]),
        key=result["scores"].__getitem__,
    )

    def spread(pair):
        return abs(pts[pair[0]] - pts[pair[1]])

    awards = [
        ["Лучший результат", names[leader], fmt(pts[leader]) + " FP"],
        ["Игрок недели", pool[top]["name"], fmt(result["scores"][top]) + " FP"],
    ]
    for title, pair in [
        ("Самый плотный матч", min(result["pairs"], key=spread)),
        ("Крупнейшая победа", max(result["pairs"], key=spread)),
    ]:
        a, b = sorted(pair, key=pts.__getitem__, reverse=True)
        if title == "Крупнейшая победа" and (
            len(ids) == 2 or spread(pair) == min(map(spread, result["pairs"]))
        ):
            continue
        awards.append(
            [title, names[a] + " — " + names[b], fmt(pts[a]) + " : " + fmt(pts[b])]
        )
    losses = {
        i: result["maximum"][i] - pts[i]
        for i in ids
        if result["maximum"][i] is not None
    }
    costly = [
        i
        for pair in result["pairs"]
        for i in pair
        if i in losses and pts[i] < max(pts[j] for j in pair) < result["maximum"][i]
    ]
    unlucky = max(costly or losses, key=losses.get, default=None)
    if unlucky is not None and losses[unlucky]:
        awards.append(
            [
                "Победа осталась на скамейке"
                if costly
                else "Можно было набрать больше",
                names[unlucky],
                "+" + fmt(losses[unlucky]) + " FP",
            ]
        )
    bench = {
        i: sum(result["scores"][p] for p in s["members"][i]["roster"][7:]) for i in ids
    }
    best = max(bench, key=bench.get)
    awards.append(["Скамейка недели", names[best], fmt(bench[best]) + " FP"])
    if result["week"] == s["end"]:
        awards.insert(
            0, ["Чемпион", names[result["winners"][0]], "Сезон " + str(s["season"])]
        )
    return awards


def records(seasons, catalogs):
    # Aggregate only explicitly linked editions, never expose Telegram IDs.
    leaders = {}
    totals = {}
    streaks = defaultdict(int)
    meetings = defaultdict(lambda: [0, 0, 0])
    champions = []

    def best(k, x, who, context, minimum=False):
        if k not in leaders or (x < leaders[k][0] if minimum else x > leaders[k][0]):
            leaders[k] = [x, who, context]

    for s in seasons:
        teams = s["members"]
        pool = catalogs[s["season"]]["players"]
        season = "S" + str(s["season"])
        if s["stage"] == "done":
            champions.append([season, teams[s["champion"]]["name"]])
        for t in teams:
            totals.setdefault(t["uid"], dict(name=t["name"], w=0, l=0, d=0, pf=0))[
                "name"
            ] = t["name"]
        for result in s["results"]:
            week = result["week"]
            context = season + " · Нед. " + str(week)
            pts = result["points"]
            for j, (a, b) in enumerate(result["pairs"]):
                u, v = teams[a]["uid"], teams[b]["uid"]
                playoff = week >= playoffs.first(s)
                winner = result["winners"][j] if pts[a] != pts[b] or playoff else None
                winner_id = teams[winner]["uid"] if winner is not None else None
                key = tuple(sorted((u, v)))
                meetings[key][2 if winner is None else key.index(winner_id)] += 1
                matchup = teams[a]["name"] + " — " + teams[b]["name"]
                if pts[a] != pts[b]:
                    best("Разгром", abs(pts[a] - pts[b]), matchup, context)
                    best(
                        "Минимальный отрыв",
                        abs(pts[a] - pts[b]),
                        matchup,
                        context,
                        True,
                    )
                for i in (a, b):
                    t = teams[i]
                    uid = t["uid"]
                    row = totals[uid]
                    row["pf"] += pts[i]
                    row["d" if winner is None else "w" if i == winner else "l"] += 1
                    streaks[uid] = streaks[uid] + 1 if i == winner else 0
                    if streaks[uid]:
                        best("Побед подряд", streaks[uid] * 100, t["name"], context)
                    best("Рекорд недели", pts[i], t["name"], context)
                    for pid in result["lineups"][i]:
                        best(
                            "Игрок в старте",
                            result["scores"][pid],
                            pool[pid]["name"],
                            context,
                        )
        if s.get("draftGames"):
            for i, points in enumerate(s["draftPoints"]):
                avg = round(points / s["draftGames"])
                best("Лучший драфт", avg, teams[i]["name"], season + " · FP за неделю")
                best(
                    "Слабейший драфт",
                    avg,
                    teams[i]["name"],
                    season + " · FP за неделю",
                    True,
                )
        for x in s.get("deals", []):
            if x["games"] and x["delta"]:
                team = x["src"] if x["delta"] > 0 else x["dst"]
                best(
                    "Выгода обмена",
                    abs(x["delta"]),
                    teams[team]["name"],
                    season + " · нед. " + str(x["week"]),
                )
    return dict(
        champions=champions,
        leaders=[
            [k, v[1], str(v[0] // 100) if k == "Побед подряд" else fmt(v[0]), v[2]]
            for k, v in leaders.items()
        ],
        meetings=[
            [totals[a]["name"], totals[b]["name"], *wl]
            for (a, b), wl in meetings.items()
        ],
        alltime=sorted(totals.values(), key=lambda t: (-2 * t["w"] - t["d"], -t["pf"])),
    )
