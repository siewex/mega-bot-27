"""One authoritative state machine per private MEGA league. Money-free, points in hundredths."""

import secrets
from collections import Counter

SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"]
SIZE = 12


def check(ok, error="Действие недоступно"):
    if not ok:
        raise ValueError(error)


def label(s):
    name = " ".join(s.split())
    check(2 <= len(name) <= 28, "Название от 2 до 28 символов")
    return name


def create(data, cat):
    n, start, end = int(data["n"]), int(data["week"]), int(data["end"])
    seconds = int(data.get("seconds", 60))
    check(n in range(2, 17, 2) and seconds in (30, 60, 90, 120))
    check(
        max(1, cat["current"]) <= start <= end - 2 and end <= 18,
        "Нужны минимум три недели до конца регулярки",
    )
    return dict(
        name=label(data["name"]),
        n=n,
        season=cat["season"],
        start=start,
        week=start,
        end=end,
        seconds=seconds,
        stage="lobby",
        members=[],
        picks=[],
        deadline=0,
        left=0,
        results=[],
        locked=False,
        priority=[],
        trades=[],
        log=[],
        rev=1,
    )


def seat(s, uid):
    return next((i for i, t in enumerate(s["members"]) if t["uid"] == uid), -1)


def turn(s):
    i, n = len(s["picks"]), s["n"]
    return i % n if i // n % 2 == 0 else n - 1 - i % n


def fits(p, slot):
    return (
        slot >= len(SLOTS)
        or p == SLOTS[slot]
        or (slot == 6 and p in ("RB", "WR", "TE"))
    )


def arrange(ids, pool):
    left = list(ids)
    starters = []
    for i in range(len(SLOTS)):
        picked = next((p for p in left if fits(pool[p]["pos"], i)), None)
        starters.append(picked)
        if picked:
            left.remove(picked)
    return starters + left


def possible(ids, pool):
    pos = Counter(pool[x]["pos"] for x in ids)
    # Reserve enough picks for each minimum. No club may hoard more than two QBs.
    return (
        pos["QB"] <= 2
        and pos["RB"] <= 6
        and pos["TE"] <= 4
        and len(ids) + arrange(ids, pool)[:7].count(None) <= SIZE
    )


def pick(s, pool, now, pid=None):
    idx = turn(s)
    team = s["members"][idx]
    roster = team["roster"]
    taken = {p["id"] for p in s["picks"]}
    auto = pid is None
    if auto:
        pid = next(
            (
                p
                for p in [*team["queue"], *pool]
                if p not in taken
                and not pool[p].get("inactive")
                and possible(roster + [p], pool)
            ),
            None,
        )
    check(
        pid in pool and not pool[pid].get("inactive") and pid not in taken,
        "Игрок уже выбран или недоступен",
    )
    check(possible(roster + [pid], pool), "Оставьте место для старта. Максимум два QB")
    roster.append(pid)
    for t in s["members"]:
        if pid in t["queue"]:
            t["queue"].remove(pid)
    s["picks"].append(dict(team=idx, id=pid, auto=auto))
    s["deadline"] = now + s["seconds"]
    if len(s["picks"]) == SIZE * s["n"]:
        s.update(stage="season", deadline=0, priority=list(reversed(range(s["n"]))))
        for t in s["members"]:
            t["roster"] = arrange(t["roster"], pool)


def tick(s, pool, now):
    if s["stage"] == "draft" and 0 < s["deadline"] <= now:
        pick(s, pool, now)
        s["rev"] += 1
        return True
    return False


def table(s):
    rows = [dict(team=i, w=0, l=0, d=0, pf=0, pa=0) for i in range(len(s["members"]))]
    for result in s["results"]:
        if result["week"] >= s["end"] - int(s["n"] > 2):
            break
        for a, b in result["pairs"]:
            for i, j in [(a, b), (b, a)]:
                x, y = result["points"][i], result["points"][j]
                row = rows[i]
                row["w" if x > y else "l" if x < y else "d"] += 1
                row["pf"] += x
                row["pa"] += y
    return sorted(
        rows, key=lambda x: (-2 * x["w"] - x["d"], -x["pf"], x["pa"], x["team"])
    )


def pairs(s):
    if s["stage"] not in ("season", "done"):
        return []
    if s["stage"] == "done":
        return s["results"][-1]["pairs"]
    if s["week"] == s["end"]:
        if s["n"] == 2:
            return [[0, 1]]
        return [s["results"][-1]["winners"]]
    if s["week"] == s["end"] - 1:
        seeds = [r["team"] for r in table(s)[:4]]
        if len(seeds) == 4:
            return [[seeds[0], seeds[3]], [seeds[1], seeds[2]]]
        return [seeds]
    order = list(range(s["n"]))
    for _ in range((s["week"] - s["start"]) % (s["n"] - 1)):
        order = order[:1] + order[-1:] + order[1:-1]
    return [[order[i], order[-1 - i]] for i in range(s["n"] // 2)]


def score(s, feed):
    if s["stage"] == "done":
        return s["results"][-1]["points"]
    return [
        sum(feed.get("scores", {}).get(p, 0) for p in t["roster"][:7])
        for t in s["members"]
    ]


def finalize(s, feed):
    check(
        feed.get("done") and feed["done"] == feed["total"] and feed.get("scores"),
        "Ждём все результаты и статистику NeonSportz",
    )
    pts = score(s, feed)
    matches = pairs(s)
    seeds = [x["team"] for x in table(s)]
    winners = [max(pair, key=lambda i: (pts[i], -seeds.index(i))) for pair in matches]
    s["results"].append(
        dict(
            week=s["week"],
            points=pts,
            pairs=matches,
            winners=winners,
            lineups=[t["roster"][:7] for t in s["members"]],
            scores={
                p: feed["scores"].get(p, 0)
                for t in s["members"]
                for p in t["roster"][:7]
            },
        )
    )
    if s["week"] == s["end"]:
        s.update(stage="done", champion=winners[0])
    else:
        s["week"] += 1
        s["locked"] = False


def replace(team, old, new, pool):
    check(old in team["roster"] and new in pool, "Проверьте состав")
    roster = [new if p == old else p for p in team["roster"]]
    check(possible(roster, pool), "После обмена не собрать старт или превышен лимит QB")
    team["roster"] = (
        roster
        if all(fits(pool[p]["pos"], i) for i, p in enumerate(roster))
        else arrange(roster, pool)
    )


def waivers(s, pool):
    owned = {p for t in s["members"] for p in t["roster"]}
    for idx in s["priority"][:]:
        t = s["members"][idx]
        claim = t["claim"]
        if not claim:
            continue
        t["claim"] = None
        new, old = claim
        if new not in owned and old in t["roster"]:
            replace(t, old, new, pool)
            owned.add(new)
            s["priority"].remove(idx)
            s["priority"].append(idx)
            s["log"].insert(
                0, f"{t['name']} • + {pool[new]['name']} / − {pool[old]['name']}"
            )
    s["trades"] = []


def action(s, uid, admin, d, pool, feed, now):
    a = d["action"]
    teams = s["members"]
    me = seat(s, uid)
    if a == "join":
        check(
            s["stage"] == "lobby" and len(teams) < s["n"] and me < 0,
            "Нет свободных мест",
        )
        name = label(d["name"])
        check(
            all(t["name"].casefold() != name.casefold() for t in teams),
            "Название уже занято",
        )
        teams.append(
            dict(name=name, uid=uid, roster=[], queue=[], claim=None, notify=False)
        )
        return
    check(me >= 0 or admin)
    if a == "notify" and me >= 0:
        teams[me]["notify"] = not teams[me]["notify"]
        return
    if s["stage"] == "lobby":
        if a == "leave" and me >= 0:
            teams.pop(me)
        elif a == "remove" and admin:
            teams.pop(int(d["team"]))
        elif a == "start" and admin:
            check(len(teams) == s["n"], "Ждём остальных участников")
            check(
                not feed.get("done"),
                "Неделя уже началась. Создайте лигу со следующей недели",
            )
            counts = Counter(p["pos"] for p in pool.values() if not p.get("inactive"))
            check(
                all(
                    counts[k] >= v * s["n"]
                    for k, v in {"QB": 2, "RB": 6, "WR": 8, "TE": 4}.items()
                ),
                "Недостаточно игроков",
            )
            secrets.SystemRandom().shuffle(teams)
            s.update(stage="draft", deadline=now + s["seconds"])
        else:
            raise ValueError("Недоступно в лобби")
        return
    if s["stage"] == "draft":
        if a == "pause" and admin and s["deadline"]:
            s.update(left=max(1, s["deadline"] - now), deadline=0)
        elif a == "resume" and admin and not s["deadline"]:
            s["deadline"] = now + s["left"]
        elif a == "queue" and me >= 0:
            p = d["id"]
            q = teams[me]["queue"]
            check(p in pool and not any(x["id"] == p for x in s["picks"]))
            if p in q:
                q.remove(p)
            else:
                check(len(q) < 30, "В очереди уже 30 игроков")
                q.append(p)
        elif a == "pick":
            check(
                s["deadline"] > now and me == turn(s) and len(s["picks"]) == d["at"],
                "Ход уже изменился",
            )
            check(isinstance(d["id"], str))
            pick(s, pool, now, d["id"])
        else:
            raise ValueError("Недоступно на драфте")
        return
    check(s["stage"] == "season" and d["week"] == s["week"], "Неделя уже завершена")
    if a == "close" and admin and s["locked"]:
        finalize(s, feed)
        return
    check(not s["locked"] and not feed.get("done"), "Составы на эту неделю закрыты")
    if a == "lock" and admin:
        s["locked"] = True
        s["trades"] = []
        for t in teams:
            t["claim"] = None
        return
    if a == "waivers" and admin:
        waivers(s, pool)
        return
    check(me >= 0)
    t = teams[me]
    roster = t["roster"]
    if a == "swap":
        i, j = roster.index(d["a"]), roster.index(d["b"])
        check(
            fits(pool[roster[i]]["pos"], j) and fits(pool[roster[j]]["pos"], i),
            "Позиции не подходят",
        )
        roster[i], roster[j] = roster[j], roster[i]
    elif a == "claim":
        p, old = d["id"], d["old"]
        check(
            p in pool
            and not pool[p].get("inactive")
            and not any(p in x["roster"] for x in teams),
            "Игрок недоступен",
        )
        replace(dict(roster=roster), old, p, pool)
        t["claim"] = [p, old]
    elif a == "cancel":
        t["claim"] = None
    elif a == "offer":
        i = int(d["team"])
        check(
            0 <= i < len(teams)
            and i != me
            and not any(x["src"] == me for x in s["trades"]),
            "Уже есть исходящее предложение",
        )
        replace(dict(roster=roster), d["give"], d["get"], pool)
        replace(dict(roster=teams[i]["roster"]), d["get"], d["give"], pool)
        s["trades"].append(
            dict(key=secrets.token_hex(6), src=me, dst=i, give=d["give"], get=d["get"])
        )
    elif a in ("accept", "reject"):
        x = next((x for x in s["trades"] if x["key"] == d["key"]), None)
        check(x and me in (x["src"], x["dst"]))
        if a == "accept":
            check(me == x["dst"])
            other = teams[x["src"]]
            replace(t, x["get"], x["give"], pool)
            replace(other, x["give"], x["get"], pool)
            t["claim"] = other["claim"] = None
            s["log"].insert(
                0,
                f"{other['name']} → {pool[x['give']]['name']} ⇄ {pool[x['get']]['name']} ← {t['name']}",
            )
            s["trades"] = [
                u
                for u in s["trades"]
                if {x["src"], me}.isdisjoint((u["src"], u["dst"]))
            ]
        else:
            s["trades"].remove(x)
    else:
        raise ValueError("Нет такой команды")
