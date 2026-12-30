"""Group announcements follow committed picks, including automatic snake runs."""

import logging
import os
from datetime import datetime
from html import escape

from aiogram.exceptions import TelegramBadRequest, TelegramRetryAfter
from aiogram.types import LinkPreviewOptions

from . import draft_clock, engine

LOG = logging.getLogger("mega.fantasy")
MAX_PICKS = 10


def destination():
    override = os.getenv("FANTASY_DRAFT_CHAT_ID", "").strip()
    raw = override or os.getenv("FANTASY_CHAT_ID", "").strip()
    try:
        return int(raw or "0")
    except ValueError:
        LOG.warning("Fantasy: укажите числовой ID чата для драфта")
        return 0


def track(previous, room, chat):
    """Persist the first unannounced pick alongside the board, never the message text."""
    pending = room.get("draftPost")
    if not chat or not room.get("draftBroadcast", True):
        room.pop("draftPost", None)
        return
    if pending and pending["chat"] != chat:
        room.pop("draftPost")
        pending = None
    if not previous:
        return
    starting = previous["stage"] == "lobby" and room["stage"] == "draft"
    if not starting and previous["stage"] != "draft":
        return
    before, after = len(previous["picks"]), len(room["picks"])
    # Replacements keep the board length. Announce just changed picks, never
    # every later pick. A queued but unsent pick already uses the latest board.
    first = pending["first"] if pending else before
    corrections = [k for k in (pending or {}).get("corrections", []) if k < after]
    changed = [
        k for k in range(min(before, after)) if previous["picks"][k] != room["picks"][k]
    ]
    if changed:
        # Even if the edited slot is still pending, an older send may be in
        # flight. Its receipt must not suppress the corrected announcement.
        corrections = list(
            dict.fromkeys(corrections + [k for k in changed if k < first])
        )
        room["draftPost"] = dict(
            pending or {},
            chat=chat,
            first=first,
            key=room["rev"],
            corrections=corrections,
        )
    if after < before:
        # Invalidate any in-flight delivery covering the old version of this pick.
        first = min(pending["first"], after) if pending else after
        room["draftPost"] = dict(
            chat=chat,
            first=first,
            key=room["rev"],
            undoFrom=after,
            corrections=corrections,
        )
    elif not pending and (starting or after > before):
        room["draftPost"] = dict(
            chat=chat, first=before, key=room["rev"], opening=starting
        )


def label(room, index):
    return f"{index // room['n'] + 1}.{index % room['n'] + 1:02d}"


def safe(text):
    # A custom team name must not create another mention or inject markup.
    return escape(str(text), quote=False).replace("@", "@\u200b")


def message(room, pool, username, stamp, *, link=True):
    event = room["draftPost"]
    board = room["picks"]
    first = event["first"]
    corrections = event.get("corrections", [])
    edits = corrections[:MAX_PICKS]
    end = min(first + MAX_PICKS - len(edits), len(board))
    live = room["stage"] == "draft"
    if live and draft_clock.wake_at(draft_clock.night(room), stamp):
        return None
    lines = [f"🏈 <b>{safe(room['name'])} · Драфт</b>"]
    if event.get("opening"):
        lines.append("Драфт начался!")
    if "undoFrom" in event:
        lines.append(
            "↩️ Комиссионер отменил выбор с пика " + label(room, event["undoFrom"]) + "."
        )
    for k in [*edits, *range(first, end)]:
        pick = board[k]
        team = room["members"][pick["team"]]
        if pick["id"] is None:
            lines.append(
                f"\n↩️ Пик <b>{label(room, k)}</b> возвращён команде {safe(team['name'])}. Остальные пики сохранены."
            )
            continue
        player = pool[pick["id"]]
        handle = None if team.get("bot") else username(team["uid"])
        owner = f" ({safe(handle)})" if handle else ""
        details = " · ".join(
            safe(player[key]) for key in ("pos", "team") if player.get(key)
        )
        extra = (
            " · Автопик"
            if pick["auto"]
            else " · Выбор комиссионера"
            if pick.get("commissioner")
            else ""
        )
        if k in edits:
            extra = " · Замена" + extra
        lines.append(
            f"\n<b>{label(room, k)}</b> · {safe(team['name'])}{owner}{extra}\n"
            f"→ <b>{safe(player['name'])}</b> · {details}"
        )
    finished = end == len(board) and len(edits) == len(corrections)
    if finished and not live:
        lines.append("\n🏁 <b>Драфт завершён!</b> Все составы собраны.")
    elif finished:
        team = room["members"][engine.turn(room)]
        active = room["deadline"] > stamp and not team.get("bot")
        if not active:
            if len(lines) == 1 or room["deadline"]:
                return None
            lines.append("\n⏸ Драфт на паузе.")
            finished = False
        else:
            uid = team["uid"]
            handle = username(uid)
            name = safe(team["name"])
            who = "@" + handle if handle else name
            if link:
                who = f'<a href="tg://user?id={int(uid)}">{who}</a>'
            club = f" · {name}" if handle else ""
            at = engine.pick_index(room)
            repeat = board and board[-1]["team"] == engine.turn(room)
            prompt = (
                "выбери заново"
                if "repickAt" in room
                else "снова твой ход"
                if repeat
                else "твой ход"
            )
            lines.append(f"\n👉 {who}, {prompt}! <b>{label(room, at)}</b>{club}")
            due = datetime.fromtimestamp(room["deadline"], draft_clock.MOSCOW)
            lines.append(f"⏱ Автопик {due:%d.%m в %H:%M:%S} МСК")
    return "\n".join(lines), end, finished


class Announcer:
    """One outstanding request per league. A timeout never blocks the draft."""

    def __init__(self, store, bot):
        self.store = store
        self.bot = bot
        self.busy = set()
        self.retry_at = {}

    def check(self, code, stamp, spawn):
        room = self.store.rooms[code]
        event = room.get("draftPost")
        if (
            not event
            or event["chat"] != self.store.draft_chat
            or code in self.busy
            or stamp < self.retry_at.get(code, 0)
        ):
            return
        if room["stage"] == "draft" and (
            draft_clock.wake_at(draft_clock.night(room), stamp)
            or (
                not room["deadline"]
                and event["first"] == len(room["picks"])
                and "undoFrom" not in event
                and not event.get("corrections")
                and not event.get("opening")
            )
        ):
            return
        self.busy.add(code)
        spawn(self.send(code, stamp))

    async def send(self, code, stamp):
        try:
            room = self.store.rooms[code]
            event = room.get("draftPost")
            if not event or event["chat"] != self.store.draft_chat:
                return
            pool = self.store.catalogs[room["season"]]["players"]
            result = message(room, pool, self.store.username, stamp)
            if not result:
                return
            text, end, finished = result
            options = dict(
                parse_mode="HTML",
                link_preview_options=LinkPreviewOptions(is_disabled=True),
            )
            try:
                await self.bot.send_message(event["chat"], text, **options)
            except TelegramBadRequest as exc:
                # A missing/unreachable Telegram account must not hide the picks.
                if "tg://user?id=" not in text or "user" not in str(exc).lower():
                    raise
                if self.store.rooms[code] is not room:
                    return
                fallback = message(room, pool, self.store.username, stamp, link=False)
                await self.bot.send_message(event["chat"], fallback[0], **options)
            self.retry_at.pop(code, None)
            latest = self.store.rooms[code]
            if latest.get("draftPost", {}).get("key") != event["key"]:
                return
            # A new pick or a DM receipt may already have been saved while awaiting Telegram.
            saved = dict(latest)
            if finished and end == len(latest["picks"]):
                saved.pop("draftPost", None)
            else:
                saved["draftPost"] = dict(
                    chat=event["chat"],
                    key=event["key"],
                    first=end,
                    corrections=event.get("corrections", [])[MAX_PICKS:],
                )
            self.store.put(code, saved)
        except TelegramRetryAfter as exc:
            self.retry_at[code] = stamp + max(1, exc.retry_after)
            LOG.warning(
                "Fantasy: Telegram задержал публикацию драфта на %s с", exc.retry_after
            )
        except Exception as exc:
            self.retry_at[code] = stamp + 30
            LOG.warning(
                "Fantasy: не удалось отправить пики в чат (%s), повтор через 30 с",
                type(exc).__name__,
            )
        finally:
            self.busy.discard(code)
