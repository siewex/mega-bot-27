"""One authoritative state machine per private MEGA league. Money-free, points in hundredths."""

import secrets
from collections import Counter

from . import analytics, draft_clock, playoffs

SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"]
SIZE = 12
CPU_NAME = "MEGA Bot"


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
    check(n in range(2, 17, 2) and seconds in (30, 60, 90, 120, *draft_clock.SLOW))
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
        night=list(draft_clock.DEFAULT_NIGHT) if seconds in draft_clock.SLOW else None,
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
        draftAt=0,
        fillBot=False,
        minHumans=n,
    )


def draft_size(s):
    """Zero means the lobby cannot yet form complete head-to-head pairs."""
    humans = len(s["members"])
    if humans < s.get("minHumans", s["n"]) or (humans % 2 and not s.get("fillBot")):
        return 0
    size = humans + humans % 2
    return size if size >= s.get("playoffTeams", 0) else 0


def set_limits(s, d):
    fill, minimum = d["fillBot"], d["minHumans"]
    check(type(fill) is bool and type(minimum) is int)
    check(
        (1 if fill and s["n"] == 2 else 2) <= minimum <= s["n"] - int(fill),
        "Проверьте минимум участников",
    )
    check(fill or minimum % 2 == 0, "Без бота нужно чётное число участников")
    check(
        minimum + minimum % 2 >= s.get("playoffTeams", 0),
        "Увеличьте минимум участников для выбранного плей-офф",
    )
    s.update(fillBot=fill, minHumans=minimum)
    s.pop("draftIssue", None)


def cancel_lottery(s):
    previous = s.pop("lottery", None)
    if previous:
        s["joinClosed"] = previous["closed"]


def draft_plan(s, d, now):
    at = d["draftAt"]
    check(
        type(at) is int and (at == 0 or now < at < 253402290000),
        "Укажите дату и время в будущем по Москве",
    )
    if s.get("lottery"):
        check(
            d["fillBot"] == s.get("fillBot", False)
            and d["minHumans"] == s.get("minHumans", s["n"]),
            "Сначала отмените жеребьёвку",
        )
    set_limits(s, d)
    if s.get("draftAt") != at:
        s.pop("remindedAt", None)
        for member in s["members"]:
            member.pop("ready", None)
    s["draftAt"] = at


def manager(name, uid):
    return dict(name=name, uid=uid, roster=[], queue=[], claim=None, notify=False)


def seat(s, uid):
    return next((i for i, t in enumerate(s["members"]) if t["uid"] == uid), -1)


def pick_index(s):
    return s.get("repickAt", len(s["picks"]))


def turn(s):
    i, n = pick_index(s), s["n"]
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


# A round is worth n ADR places. These costs only affect this team's auto-pick.
REQUIRED = Counter(SLOTS[:-1])


def position_cost(pos, count):
    if pos == "QB":
        # A second QB can only cover one slot. Defer it by a full draft in the ADR comparison.
        return SIZE * count
    if pos == "TE":
        return 3 * count
    return 0.5 * count + 1.5 * max(0, count - 2)


def auto_pick(s, pool):
    team = s["members"][turn(s)]
    ids = team["roster"]
    counts = Counter(pool[x]["pos"] for x in ids)
    flex_open = all(counts[p] <= REQUIRED[p] for p in ("RB", "WR", "TE"))
    taken = {p["id"] for p in s["picks"]}
    queue = {x: i for i, x in enumerate(team["queue"])}
    stages = {}
    winner = best = None
    for order, (pid, player) in enumerate(pool.items()):
        if pid in taken or player.get("inactive"):
            continue
        pos = player["pos"]
        if pos not in REQUIRED:
            continue
        # Slot eligibility is identical for all players of the same position.
        if pos not in stages:
            tier = (
                0
                if counts[pos] < REQUIRED[pos]
                else 1
                if flex_open and pos != "QB"
                else 2
            )
            stages[pos] = tier if possible(ids + [pid], pool) else None
        if stages[pos] is None:
            continue
        rank = player.get("adr")
        adjusted = (rank or order + 1) + s["n"] * position_cost(pos, counts[pos])
        key = (stages[pos], queue.get(pid, len(queue)), rank is None, adjusted, order)
        if best is None or key < best:
            winner, best = pid, key
    return winner


def release_pick(s, pick):
    pid = pick["id"]
    s["members"][pick["team"]]["roster"].remove(pid)
    for t in s["members"]:
        idx = t.get("queueBefore", {}).pop(pid, None)
        if idx is not None and len(t["queue"]) < 30 and pid not in t["queue"]:
            t["queue"].insert(idx, pid)


def pick(s, pool, now, pid=None, *, commissioner=False):
    idx = turn(s)
    team = s["members"][idx]
    roster = team["roster"]
    auto = pid is None
    if auto:
        pid = auto_pick(s, pool)
    taken = {p["id"] for p in s["picks"]}
    check(
        pid in pool and not pool[pid].get("inactive") and pid not in taken,
        "Игрок уже выбран или недоступен",
    )
    check(
        pool[pid]["pos"] != "QB" or sum(pool[x]["pos"] == "QB" for x in roster) < 2,
        "Максимум 2 QB на весь состав, включая запас",
    )
    check(
        possible(roster + [pid], pool),
        "Проверьте места для старта и лимиты QB, RB и TE",
    )
    entry = dict(team=idx, id=pid, auto=auto)
    if commissioner:
        entry["commissioner"] = True
    if "repickAt" in s:
        at = s.pop("repickAt")
        check(s["picks"][at]["team"] == idx and s["picks"][at]["id"] is None)
        place = sum(1 for p in s["picks"][:at] if p["team"] == idx)
        roster.insert(place, pid)
        s["picks"][at] = entry
        draft_clock.restore(s, now)
    else:
        roster.append(pid)
        s["picks"].append(entry)
        if len(s["picks"]) < SIZE * s["n"]:
            draft_clock.begin(s, now)
    for t in s["members"]:
        if pid in t["queue"]:
            t.setdefault("queueBefore", {})[pid] = t["queue"].index(pid)
            t["queue"].remove(pid)
    if len(s["picks"]) == SIZE * s["n"]:
        s.pop("turnClock", None)
        s.update(stage="season", deadline=0, priority=list(reversed(range(s["n"]))))
        for t in s["members"]:
            t.pop("queueBefore", None)
            t["roster"] = arrange(t["roster"], pool)


def turn_due(s, now):
    return (
        s["stage"] == "draft"
        and s["deadline"] > 0
        and (s["deadline"] <= now or s["members"][turn(s)].get("bot", False))
        and not draft_clock.wake_at(draft_clock.night(s), now)
    )


def tick(s, pool, now):
    if turn_due(s, now):
        pick(s, pool, now)
        bot_turns(s, pool, now)
        s["rev"] += 1
        return True
    return False


def bot_turns(s, pool, now):
    # At the end of a snake round the same bot can have two consecutive picks.
    while (
        s["stage"] == "draft"
        and s["deadline"]
        and s["members"][turn(s)].get("bot")
        and not draft_clock.wake_at(draft_clock.night(s), now)
    ):
        pick(s, pool, now)


def bot_lineup(team, pool, info):
    # Use the same pre-game estimates available to everyone, never actual scores.
    def priority(pid):
        prediction, _, _, status = info["estimates"].get(pid, [None, None, [], "out"])
        p = pool[pid]
        return (status != "ok", -(prediction or 0), p.get("adr") or 99999)

    ordered = arrange(sorted(team["roster"], key=priority), pool)
    if None not in ordered:
        team["roster"] = ordered


def table(s):
    rows = [dict(team=i, w=0, l=0, d=0, pf=0, pa=0) for i in range(len(s["members"]))]
    for result in s["results"]:
        if result["week"] >= playoffs.first(s):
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
    if s["week"] >= playoffs.first(s):
        return playoffs.matchups(s, [r["team"] for r in table(s)])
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
    regular = s["week"] < playoffs.first(s)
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


def on_bye(s, i):
    return (
        s["stage"] == "season"
        and playoffs.spots(s) == 6
        and s["week"] == playoffs.first(s)
        and i in [x["team"] for x in table(s)[:2]]
    )


def is_contender(s, i):
    return s["stage"] == "season" and (
        on_bye(s, i) or any(i in pair for pair in pairs(s))
    )


def trading(s):
    return not s.get("tradeStop") and s["week"] <= s.get("tradeUntil", s["end"])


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


def bid_rows(s, teams=None):
    """Snapshot active bids without exposing Telegram IDs or changing their order."""
    rows = []
    for rank, i in enumerate(s["priority"], 1):
        if teams is not None and i not in teams:
            continue
        t = s["members"][i]
        for new, old, bid in claims(t):
            rows.append(
                dict(
                    team=i,
                    name=t["name"],
                    id=new,
                    drop=old,
                    bid=bid,
                    priority=rank,
                    budget=t.get("budget", 100),
                )
            )
    return rows


def record_bids(s, rows, stamp, kind):
    if rows:
        s.setdefault("waiverHistory", []).insert(
            0, dict(week=s["week"], stamp=stamp, kind=kind, rows=rows)
        )


def clear_bids(s, teams, stamp, kind):
    # Automatic lock and accepted trades used to remove pending bids silently.
    rows = bid_rows(s, teams)
    for row in rows:
        row.update(status=kind, left=row["budget"])
    record_bids(s, rows, stamp, kind)
    for i in teams:
        set_bids(s["members"][i], [])


def lock(s, stamp=None):
    s.update(locked=True, trades=[])
    s.pop("manualLock", None)
    clear_bids(s, range(len(s["members"])), stamp, "locked")


def waivers(s, pool, stamp=None):
    pending = bid_rows(s)
    check(pending, "Нет заявок для обработки")
    owned = {p for t in s["members"] for p in t["roster"]}
    winners = {}
    winning_orders = {}
    results = []
    for t in s["members"]:
        set_bids(t, [])
    while pending:
        # A win moves that team to the back immediately, including within a run.
        b = max(
            range(len(pending)),
            key=lambda j: (pending[j]["bid"], -s["priority"].index(pending[j]["team"])),
        )
        row = pending.pop(b)
        results.append(row)
        price, i, new, old = row["bid"], row["team"], row["id"], row["drop"]
        t = s["members"][i]
        budget = t.get("budget", 100)
        row.update(budget=budget, left=budget, priority=s["priority"].index(i) + 1)
        if new in owned:
            prior = winners.get(new)
            if prior and price == prior["bid"]:
                # Show both priority numbers from the moment this tie was decided.
                row["priority"] = winning_orders[new].index(i) + 1
            row["status"] = (
                "taken" if not prior else "tie" if price == prior["bid"] else "outbid"
            )
            continue
        if price > budget:
            row["status"] = "budget"
            continue
        if not is_contender(s, i):
            row["status"] = "eliminated"
            continue
        if old and old not in t["roster"]:
            row["status"] = "dropped"
            continue
        try:
            roster = replacement(t["roster"], old, new, pool)
        except ValueError as exc:
            row.update(status="invalid", reason=str(exc))
            continue
        row.update(status="won", left=budget - price)
        winners[new] = row
        winning_orders[new] = s["priority"][:]
        t.update(roster=roster, budget=budget - price)
        owned.add(new)
        s["priority"].remove(i)
        s["priority"].append(i)
        drop = " / − " + pool[old]["name"] if old else ""
        s["log"].insert(
            0,
            f"Нед. {s['week']} · {t['name']} • + {pool[new]['name']}{drop} · ${price}",
        )
    record_bids(s, results, stamp, "run")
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


def market(s, me, d, pool, stamp=None):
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
        check(not teams[i].get("bot"), "Бот не участвует в обменах")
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
        clear_bids(s, (x["src"], me), stamp, "trade")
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
        check(not s.get("joinClosed"), "Регистрация в лиге закрыта")
        check(
            s["stage"] == "lobby" and len(teams) < s["n"] and me < 0,
            "Нет свободных мест",
        )
        name = label(d["name"])
        check(
            all(t["name"].casefold() != name.casefold() for t in teams),
            "Название уже занято",
        )
        check(
            name.casefold() != CPU_NAME.casefold(), "Это имя зарезервировано за ботом"
        )
        teams.append(dict(manager(name, uid), budget=s.get("faab", 100)))
        return
    check(me >= 0 or admin)
    if a == "notify" and me >= 0:
        teams[me]["notify"] = not teams[me]["notify"]
        return
    if s["stage"] == "lobby":
        if a == "ready" and me >= 0:
            check(type(d["ready"]) is bool)
            check(d["draftAt"] == s.get("draftAt", 0), "Дата драфта изменилась")
            teams[me]["ready"] = d["ready"]
        elif a == "leave" and me >= 0:
            cancel_lottery(s)
            teams.pop(me)
        elif a == "remove" and admin:
            check(type(d["team"]) is int and 0 <= d["team"] < len(teams))
            cancel_lottery(s)
            teams.pop(d["team"])
        elif a == "plan" and admin:
            draft_plan(s, d, now)
        elif a == "start" and admin:
            size = draft_size(s)
            check(size and size <= s["n"], "Ждём остальных участников")
            check(
                not feed.get("done"),
                "Неделя уже началась. Измените первую неделю в настройках формата",
            )
            counts = Counter(p["pos"] for p in pool.values() if not p.get("inactive"))
            check(
                all(
                    counts[k] >= v * size
                    for k, v in {"QB": 2, "RB": 6, "WR": 8, "TE": 4}.items()
                ),
                "Недостаточно игроков",
            )
            if size > len(teams):
                name = (
                    CPU_NAME
                    if all(t["name"].casefold() != CPU_NAME.casefold() for t in teams)
                    else "MEGA Bot · CPU"
                )
                teams.append(
                    dict(manager(name, -1), bot=True, budget=s.get("faab", 100))
                )
            for member in teams:
                member.pop("ready", None)
            s.update(n=size, draftAt=0, startedAt=now)
            s.pop("draftIssue", None)
            if s.get("lottery"):
                slots = s["lottery"]["slots"]
                check(
                    sorted(i if i != -1 else size - 1 for i in slots)
                    == list(range(size)),
                    "Проверьте состав жеребьёвки",
                )
                teams[:] = [teams[i] for i in slots]
                s["lottery"]["slots"] = list(range(size))
            elif not s.get("fixedOrder"):
                secrets.SystemRandom().shuffle(teams)
            s["stage"] = "draft"
            s["draftLink"] = secrets.token_hex(8)
            draft_clock.begin(s, now)
            bot_turns(s, pool, now)
        else:
            raise ValueError("Недоступно в лобби")
        return
    if s["stage"] == "draft":
        if a == "pause" and admin and s["deadline"]:
            check(s["deadline"] > now, "Ход уже завершён")
            s.update(left=draft_clock.remaining(s, now), deadline=0)
        elif a == "resume" and admin and not s["deadline"]:
            s["deadline"] = draft_clock.finish(draft_clock.night(s), now, s["left"])
            s["left"] = 0
            bot_turns(s, pool, now)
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
                not draft_clock.wake_at(draft_clock.night(s), now),
                "Ночная пауза. Можно пополнить очередь",
            )
            check(
                s["deadline"] > now
                and me == turn(s)
                and type(d["at"]) is int
                and pick_index(s) == d["at"],
                "Ход уже изменился",
            )
            check(isinstance(d["id"], str))
            pick(s, pool, now, d["id"])
            bot_turns(s, pool, now)
        else:
            raise ValueError("Недоступно на драфте")
        return
    check(s["stage"] == "season" and d["week"] == s["week"], "Неделя уже завершена")
    if a == "close" and admin and s["locked"]:
        finalize(s, feed, pool)
        s.pop("manualLock", None)
        return
    check(not s["locked"] and not feed.get("done"), "Составы на эту неделю закрыты")
    if a == "lock" and admin:
        lock(s, now)
        s["manualLock"] = s["week"]
        return
    if a == "waivers" and admin:
        waivers(s, pool, now)
        return
    check(me >= 0 and is_contender(s, me), "Команда завершила сезон")
    if a in ("offer", "accept", "block") and not (a == "block" and d.get("remove")):
        check(trading(s), "Обмены закрыты комиссионером или истёк срок")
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
        market(s, me, d, pool, now)
