"""One authoritative state machine per private MEGA league. Money-free, points in hundredths."""

import secrets
from collections import Counter

from . import analytics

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


def optimal(ids, pool, scores):
    # Mandatory slots first, then the best remaining eligible FLEX.
    lineup = arrange(sorted(ids, key=lambda p: -scores.get(p, 0)), pool)[:7]
    # The source may have reassigned a position since the lineup was locked.
    if None in lineup:
        return None, None
    return lineup, sum(scores.get(p, 0) for p in lineup)


def finalize(s, feed, pool):
    check(
        feed.get("done") and feed["done"] == feed["total"] and feed.get("scores"),
        "Ждём все результаты и статистику NeonSportz",
    )
    pts = score(s, feed)
    matches = pairs(s)
    seeds = [x["team"] for x in table(s)]
    regular = s["week"] < s["end"] - int(s["n"] > 2)
    winners = [
        None
        if regular and pts[a] == pts[b]
        else max((a, b), key=lambda i: (pts[i], -seeds.index(i)))
        for a, b in matches
    ]
    scores = feed["scores"]
    best = []
    for t in s["members"]:
        roster = t["roster"]
        valid = all(fits(pool[p]["pos"], i) for i, p in enumerate(roster[:7]))
        best.append(optimal(roster, pool, scores) if valid else (None, None))
    if regular:
        drafted = [[] for _ in s["members"]]
        for pick_info in s["picks"]:
            drafted[pick_info["team"]].append(pick_info["id"])
        possible_points = [optimal(ids, pool, scores)[1] for ids in drafted]
        if None not in possible_points:
            s["draftGames"] = s.get("draftGames", 0) + 1
            draft = s.setdefault("draftPoints", [0] * s["n"])
            for i, value in enumerate(possible_points):
                draft[i] += value
    for deal in s.get("deals", []):
        if any(deal["src"] in x for x in matches) and any(
            deal["dst"] in x for x in matches
        ):
            deal["games"] += 1
            deal["delta"] += sum(scores.get(p, 0) for p in deal["get"]) - sum(
                scores.get(p, 0) for p in deal["give"]
            )
    s["results"].append(
        dict(
            week=s["week"],
            points=pts,
            pairs=matches,
            winners=winners,
            lineups=[t["roster"][:7] for t in s["members"]],
            rosters=[t["roster"][:] for t in s["members"]],
            optimal=[x[0] for x in best],
            maximum=[x[1] for x in best],
            scores={
                p: feed["scores"].get(p, 0) for t in s["members"] for p in t["roster"]
            },
        )
    )
    last = s["results"][-1]
    last["awards"] = analytics.report(s, last, pool)
    if s["week"] == s["end"]:
        s.update(stage="done", champion=winners[0])
    else:
        s["week"] += 1
        s["locked"] = False


def is_contender(s, i):
    return s["stage"] == "season" and any(i in pair for pair in pairs(s))


def placed(ids, pool):
    check(
        len(ids) in (SIZE, SIZE - 1) and len(ids) == len(set(ids)),
        "В составе должно остаться 11 или 12 игроков",
    )
    check(possible(ids, pool), "Нарушен лимит позиции")
    result = arrange(ids, pool)
    check(None not in result, "После сделки не собрать старт")
    return ids if all(fits(pool[p]["pos"], i) for i, p in enumerate(ids)) else result


def replacement(roster, old, new, pool):
    check(
        new in pool and not pool[new].get("inactive") and new not in roster,
        "Игрок недоступен",
    )
    if old:
        check(old in roster, "Проверьте состав")
        return placed([new if p == old else p for p in roster], pool)
    check(len(roster) < SIZE, "Выберите игрока на отчисление")
    return placed(roster + [new], pool)


def claims(t):
    if "bids" in t:
        return t["bids"]
    return [t["claim"] + [0]] if t.get("claim") else []


def set_bids(t, bids):
    t["bids"] = bids
    t["claim"] = bids[0][:2] if bids else None


def lock(s):
    s.update(locked=True, trades=[])
    for t in s["members"]:
        set_bids(t, [])


def waivers(s, pool):
    owned = {p for t in s["members"] for p in t["roster"]}
    pending = [
        (price, i, new, old)
        for i in s["priority"]
        for new, old, price in claims(s["members"][i])
    ]
    for t in s["members"]:
        set_bids(t, [])
    while pending:
        b = max(
            range(len(pending)),
            key=lambda j: (pending[j][0], -s["priority"].index(pending[j][1])),
        )
        price, i, new, old = pending.pop(b)
        t = s["members"][i]
        if new in owned or price > t.get("budget", 100) or not is_contender(s, i):
            continue
        try:
            roster = replacement(t["roster"], old, new, pool)
        except ValueError:
            continue
        t.update(roster=roster, budget=t.get("budget", 100) - price)
        owned.add(new)
        s["priority"].remove(i)
        s["priority"].append(i)
        drop = " / − " + pool[old]["name"] if old else ""
        s["log"].insert(
            0,
            f"Нед. {s['week']} · {t['name']} • + {pool[new]['name']}{drop} · ${price}",
        )
    s["trades"] = []
    clean_block(s)


def clean_block(s):
    for t in s["members"]:
        t["block"] = {p: n for p, n in t.get("block", {}).items() if p in t["roster"]}


def package(v):
    ids = [v] if isinstance(v, str) else v
    check(
        isinstance(ids, list)
        and 1 <= len(ids) <= 2
        and all(isinstance(p, str) for p in ids)
        and len(set(ids)) == len(ids),
        "Выберите одного или двух игроков",
    )
    return ids


def deal_rosters(s, x, pool):
    give, get = package(x["give"]), package(x["get"])
    result = []
    for i, send, take in [(x["src"], give, get), (x["dst"], get, give)]:
        check(is_contender(s, i), "Участник выбыл из борьбы")
        ids = list(s["members"][i]["roster"])
        check(all(p in ids for p in send), "Состав изменился")
        incoming = iter(take)
        roster = [next(incoming, None) if p in send else p for p in ids] + list(
            incoming
        )
        roster = [p for p in roster if p is not None]
        if len(roster) > SIZE:
            drop = x.get("drop")
            check(
                drop in ids and drop not in send,
                "Выберите отчисление для команды, получающей двух игроков",
            )
            roster.remove(drop)
        result.append(placed(roster, pool))
    return result


def market(s, me, d, pool):
    teams = s["members"]
    t = teams[me]
    a = d["action"]
    if a == "block":
        pid = d["id"]
        check(pid in t["roster"])
        board = t.setdefault("block", {})
        if d.get("remove"):
            board.pop(pid, None)
        else:
            board[pid] = " ".join(d.get("note", "").split())[:100]
    elif a == "claim":
        pid, old = d["id"], d.get("old")
        bid = d.get("bid", 0)
        check(
            type(bid) is int and 0 <= bid <= t.get("budget", 100),
            "Ставка превышает остаток FAAB или указана неверно",
        )
        check(not any(pid in x["roster"] for x in teams), "Игрок уже занят")
        replacement(t["roster"], old, pid, pool)
        others = [x for x in claims(t) if x[0] != pid]
        check(len(others) < 5, "Максимум 5 заявок на рассмотрении")
        set_bids(t, others + [[pid, old, bid]])
    elif a == "cancel":
        set_bids(t, [x for x in claims(t) if d.get("id") and x[0] != d["id"]])
    elif a == "offer":
        i = int(d["team"])
        check(0 <= i < len(teams) and i != me)
        counter = d.get("counter")
        if counter:
            check(
                any(
                    x["key"] == counter and x["src"] == i and x["dst"] == me
                    for x in s["trades"]
                ),
                "Предложение уже закрыто",
            )
        x = dict(
            key=secrets.token_hex(6),
            src=me,
            dst=i,
            give=package(d["give"]),
            get=package(d["get"]),
            drop=d.get("drop"),
        )
        deal_rosters(s, x, pool)
        s["trades"] = [
            u
            for u in s["trades"]
            if u["key"] != counter and (u["src"], u["dst"]) != (me, i)
        ] + [x]
    elif a in ("accept", "reject"):
        x = next((x for x in s["trades"] if x["key"] == d["key"]), None)
        check(x and me in (x["src"], x["dst"]), "Обмен уже закрыт")
        if a == "reject":
            s["trades"].remove(x)
            return
        check(me == x["dst"])
        other = teams[x["src"]]
        other["roster"], t["roster"] = deal_rosters(s, x, pool)
        for side in (other, t):
            set_bids(side, [])
        send, take = package(x["give"]), package(x["get"])
        names = lambda group: ", ".join(pool[p]["name"] for p in group)
        s["log"].insert(
            0,
            f"Нед. {s['week']} · {other['name']} отдаёт {names(send)} ⇄ {t['name']} отдаёт {names(take)}",
        )
        s.setdefault("deals", []).append(
            dict(
                src=x["src"],
                dst=me,
                give=send,
                get=take,
                week=s["week"],
                delta=0,
                games=0,
            )
        )
        s["trades"] = [
            u for u in s["trades"] if {x["src"], me}.isdisjoint((u["src"], u["dst"]))
        ]
        clean_block(s)
    else:
        raise ValueError("Нет такой команды")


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
        finalize(s, feed, pool)
        return
    check(not s["locked"] and not feed.get("done"), "Составы на эту неделю закрыты")
    if a == "lock" and admin:
        lock(s)
        return
    if a == "waivers" and admin:
        waivers(s, pool)
        return
    check(me >= 0 and is_contender(s, me), "Команда завершила сезон")
    t = teams[me]
    roster = t["roster"]
    if a == "swap":
        i, j = roster.index(d["a"]), roster.index(d["b"])
        check(
            fits(pool[roster[i]]["pos"], j) and fits(pool[roster[j]]["pos"], i),
            "Позиции не подходят",
        )
        roster[i], roster[j] = roster[j], roster[i]
    else:
        market(s, me, d, pool)
