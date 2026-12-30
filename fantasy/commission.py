"""Commissioner actions use the same atomic room save as normal gameplay."""

import secrets

from . import draft_clock, playoffs
from . import engine as game

ACTIONS = {
    "lottery",
    "cancelDraw",
    "leagueName",
    "format",
    "access",
    "order",
    "seconds",
    "extend",
    "forcePick",
    "undo",
    "rewind",
    "reopenPick",
    "editPick",
    "commissionPick",
    "renameTeam",
    "balance",
    "tradeRules",
    "advanceMode",
    "draftBroadcast",
    "unlock",
}


def number(value, lo, hi):
    game.check(type(value) is int and lo <= value <= hi, "Проверьте числовое значение")
    return value


def flag(value):
    game.check(type(value) is bool)
    return value


def history(s, now, who, note):
    log = s.setdefault("audit", [])
    log.insert(0, [now, who, note])
    del log[150:]


def standard_note(s, old, a, d):
    if a == "waivers":
        rows = s["waiverHistory"][0]["rows"]
        won = [row for row in rows if row["status"] == "won"]
        return f"Неделя {s['week']} · FAAB · заявок {len(rows)}, выполнено {len(won)}, списано ${sum(row['bid'] for row in won)}"
    if a == "remove":
        return "Из лобби исключена команда " + old["members"][d["team"]]["name"]
    return {
        "create": "Лига создана",
        "plan": "Обновлены настройки драфта",
        "start": f"Драфт запущен · {s['n']} команд",
        "pause": "Драфт на паузе",
        "resume": "Драфт продолжен",
        "lock": f"Неделя {s['week']} · составы закрыты",
        "close": f"Неделя {old['week'] if old else s['week']} · итоги подтверждены",
    }.get(a)


def select_previous(s, d):
    at = number(d["at"], 0, len(s["picks"]) - 1)
    pick = s["picks"][at]
    game.check(
        d.get("expectedId") == pick["id"] and pick["id"],
        "Этот пик изменился. Откройте список заново",
    )
    return at


def undo(s, pool, at=None):
    game.check(not s["deadline"] and "repickAt" not in s, "Откат сейчас недоступен")
    if at is None:
        at = next(
            (
                k
                for k in reversed(range(len(s["picks"])))
                if not s["members"][s["picks"][k]["team"]].get("bot")
            ),
            None,
        )
        game.check(at is not None, "Нет выбора участника для отмены")
    end = len(s["picks"])
    while len(s["picks"]) > at:
        game.release_pick(s, s["picks"].pop())
    draft_clock.begin(s)
    return f"Откат с пика №{at + 1} · отменено {end - at} · ход {s['members'][game.turn(s)]['name']}"


def manage_pick(s, d, pool, stamp):
    game.check(not s["deadline"], "Сначала поставьте драфт на паузу")
    a = d["action"]
    if a in ("undo", "rewind", "editPick", "reopenPick"):
        game.check("repickAt" not in s, "Сначала завершите повторный выбор")
        if a == "undo":
            return undo(s, pool)
        at = select_previous(s, d)
        if a == "rewind":
            return undo(s, pool, at)
        old = s["picks"][at]
        idx = old["team"]
        title = (
            f"Пик №{at + 1} · {s['members'][idx]['name']} · {pool[old['id']]['name']}"
        )
        if a == "editPick":
            game.check(
                isinstance(d.get("id"), str) and d["id"] != old["id"],
                "Выберите другого игрока",
            )
        draft_clock.suspend(s)
        s["repickAt"] = at
        game.release_pick(s, old)
        s["picks"][at] = dict(team=idx, id=None, auto=False)
        if a == "reopenPick":
            return title + " · возвращён команде"
        game.pick(s, pool, stamp, d["id"], commissioner=True)
        return title + " → " + pool[d["id"]]["name"]
    game.check(
        not draft_clock.wake_at(draft_clock.night(s), stamp), "Идёт ночная пауза"
    )
    at = game.pick_index(s)
    idx = game.turn(s)
    manual = a == "commissionPick"
    if manual:
        game.check(
            type(d.get("at")) is int
            and d["at"] == at
            and type(d.get("team")) is int
            and d["team"] == idx,
            "Ход уже изменился",
        )
        game.check(isinstance(d.get("id"), str), "Выберите игрока")
    game.pick(s, pool, stamp, d["id"] if manual else None, commissioner=manual)
    pid = s["picks"][at]["id"]
    game.bot_turns(s, pool, stamp)
    if s["stage"] == "draft" and s["deadline"]:
        s.update(deadline=0, left=s["seconds"])
    what = "Выбор комиссионера" if manual else "Автопик"
    return f"{what} №{at + 1} · {s['members'][idx]['name']} · {pool[pid]['name']}"


def draw(s, stamp):
    game.check(not s.get("lottery"), "Жеребьёвка уже состоялась")
    size = game.draft_size(s)
    game.check(size, "Сначала соберите нужное число участников или настройте MEGA Bot")
    slots = list(range(len(s["members"])))
    if size > len(slots):
        slots.append(-1)
    secrets.SystemRandom().shuffle(slots)
    s["drawCount"] = s.get("drawCount", 0) + 1
    s["lottery"] = dict(at=stamp, slots=slots, closed=s.get("joinClosed", False))
    s["joinClosed"] = True
    order = ", ".join(
        game.CPU_NAME if i < 0 else s["members"][i]["name"] for i in slots
    )
    return f"Жеребьёвка №{s['drawCount']} · {order}"


def change(s, d, cat, feed, stamp):
    a = d["action"]
    stage = s["stage"]
    teams = s["members"]
    pool = cat["players"]
    game.check(stage != "done", "Сезон завершён")
    if a == "leagueName":
        old = s["name"]
        s["name"] = game.label(d["name"])
        return old + " → " + s["name"]
    if a == "renameTeam":
        t = teams[number(d["team"], 0, len(teams) - 1)]
        name = game.label(d["name"])
        game.check(not t.get("bot"))
        game.check(
            name.casefold() != game.CPU_NAME.casefold()
            and all(m is t or m["name"].casefold() != name.casefold() for m in teams),
            "Это название уже занято",
        )
        old = t["name"]
        t["name"] = name
        return "Команда · " + old + " → " + name
    if a == "draftBroadcast":
        game.check(stage in ("lobby", "draft"))
        s["draftBroadcast"] = flag(d["enabled"])
        return "Публикация пиков в Telegram " + (
            "включена" if s["draftBroadcast"] else "отключена"
        )
    if a == "advanceMode":
        s["autoAdvance"] = flag(d["enabled"])
        return "Автопереход " + ("включён" if s["autoAdvance"] else "выключен")
    if a == "tradeRules":
        s["tradeStop"] = not flag(d["enabled"])
        s["tradeUntil"] = number(d["until"], s["start"], s["end"])
        return (
            "Обмены разрешены до недели " + str(s["tradeUntil"]) + " включительно"
            if not s["tradeStop"]
            else "Обмены приостановлены"
        )
    if a == "seconds":
        game.check(stage in ("lobby", "draft"))
        val = number(d["seconds"], 15, max(draft_clock.SLOW))
        window = None
        if val in draft_clock.SLOW:
            window = d.get("night", list(draft_clock.DEFAULT_NIGHT))
            if window is not None:
                game.check(
                    type(window) is list and len(window) == 2, "Укажите время паузы"
                )
                start, end = [number(m, 0, 1439) for m in window]
                game.check(
                    0 < (end - start) % 1440 <= 1380,
                    "Оставьте хотя бы час на драфт и укажите разное время начала и конца паузы",
                )
                pause = f"пауза {start // 60:02}:{start % 60:02}–{end // 60:02}:{end % 60:02} МСК"
            else:
                pause = "без ночной паузы"
            label = f"{val // 3600} ч · {pause}"
        else:
            number(val, 15, 180)
            label = f"{val} сек."
        if stage == "draft" and "turnClock" not in s:
            # Preserve the running clock for leagues saved by older versions.
            s["turnClock"] = dict(seconds=s["seconds"], night=None, serial=0, sent=0)
        s.update(seconds=val, night=window)
        return "Лимит на выбор · " + label
    if stage == "lobby":
        if a == "lottery":
            return draw(s, stamp)
        if a == "cancelDraw":
            game.check(s.get("lottery"), "Нет действующей жеребьёвки")
            game.cancel_lottery(s)
            return f"Жеребьёвка №{s['drawCount']} отменена"
        if a in ("access", "format", "order"):
            game.check(not s.get("lottery"), "Сначала отмените жеребьёвку")
        if a == "access":
            s["joinClosed"] = not flag(d["enabled"])
            return "Регистрация " + ("закрыта" if s["joinClosed"] else "открыта")
        if a == "format":
            n = number(d["n"], 2, 16)
            game.check(
                n % 2 == 0 and n >= len(teams), "Мест должно хватать всем участникам"
            )
            start = number(d["start"], max(1, cat["current"]), 16)
            end = number(d["end"], start + 2, 18)
            size = number(d["playoffTeams"], 0, n)
            game.check(size in (0, 2, 4, 6, 8), "Проверьте размер плей-офф")
            budget = number(d["faab"], 0, 1000)
            s.update(
                n=n, week=start, start=start, end=end, playoffTeams=size, faab=budget
            )
            game.check(
                playoffs.first(s) > start,
                "Нужна хотя бы одна неделя регулярки до плей-офф",
            )
            game.set_limits(s, d)
            if "tradeUntil" in s:
                s["tradeUntil"] = max(start, min(end, s["tradeUntil"]))
            for t in teams:
                t["budget"] = budget
            return f"Формат · до {n} команд, недели {start}–{end}, ПО {playoffs.spots(s)}, FAAB ${budget}"
        if a == "order":
            order = d["order"]
            game.check(
                isinstance(order, list)
                and all(type(i) is int for i in order)
                and sorted(order) == list(range(len(teams))),
                "Состав лиги изменился",
            )
            s["fixedOrder"] = flag(d["fixed"])
            if s["fixedOrder"]:
                s["members"] = [teams[i] for i in order]
            return (
                "Порядок драфта задан вручную"
                if s["fixedOrder"]
                else "Случайный порядок драфта"
            )
    if stage == "draft":
        if a == "extend":
            game.check(s["deadline"] > stamp or not s["deadline"], "Ход уже завершён")
            left = draft_clock.remaining(s, stamp)
            if draft_clock.slow(s):
                game.check(
                    left + 900 <= draft_clock.current(s)["seconds"] + 3600,
                    "Можно добавить максимум час сверх лимита",
                )
                extra, label = 900, "15 минут"
            else:
                game.check(left <= 270, "Максимум 5 минут")
                extra, label = 30, "30 секунд"
            if s["deadline"]:
                s["deadline"] = draft_clock.finish(
                    draft_clock.night(s), stamp, left + extra
                )
            else:
                s["left"] = left + extra
            return f"Выбор №{game.pick_index(s) + 1} · добавлено {label}"
        if a in (
            "forcePick",
            "commissionPick",
            "undo",
            "rewind",
            "editPick",
            "reopenPick",
        ):
            return manage_pick(s, d, pool, stamp)
    if stage == "season":
        if a == "unlock":
            game.check(
                s["locked"] and s.get("manualLock") == s["week"],
                "Можно открыть только вручную закрытые составы",
            )
            game.check(
                not (s.get("advanceEvent") or s.get("advanceTo") or feed.get("done")),
                "Неделя уже началась или завершена",
            )
            game.check(
                feed.get("total") and 0 <= stamp - feed.get("stamp", 0) < 120,
                "Сначала обновите расписание NeonSportz",
            )
            s.update(locked=False)
            s.pop("manualLock", None)
            return f"Неделя {s['week']} · составы открыты повторно"
        if a == "balance":
            t = teams[number(d["team"], 0, len(teams) - 1)]
            game.check(not t.get("bot"))
            balance = number(d["amount"], 0, 1000)
            reason = " ".join(d["reason"].split())
            game.check(3 <= len(reason) <= 100, "Укажите причину изменения бюджета")
            old = t.get("budget", 100)
            t["budget"] = balance
            return f"FAAB · {t['name']} · ${old} → ${balance} · {reason}"
    raise ValueError("На этом этапе действие недоступно")
