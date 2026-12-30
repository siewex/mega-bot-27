"""Public results of confirmed FAAB runs, delivered after the league commit."""

import asyncio
import logging
import os
import re
from html import escape, unescape

from aiogram.exceptions import (
    TelegramBadRequest,
    TelegramForbiddenError,
    TelegramRetryAfter,
)
from aiogram.types import BufferedInputFile, LinkPreviewOptions

from . import waiver_card

LOG = logging.getLogger("mega.fantasy")
REASONS = {
    "outbid": "Ставка ниже",
    "tie": "Уступили по приоритету",
    "budget": "Не хватило бюджета",
    "taken": "Игрок уже занят",
    "eliminated": "Команда выбыла",
    "dropped": "Состав изменился",
    "invalid": "Ограничения состава",
}


def destination():
    raw = (
        os.getenv("FANTASY_WAIVER_CHAT_ID", "").strip()
        or os.getenv("FANTASY_CHAT_ID", "").strip()
    )
    try:
        return int(raw or "0")
    except ValueError:
        LOG.warning("Fantasy: укажите числовой ID чата для вейверов")
        return 0


def clean(value):
    return " ".join(str(value or "").split())


def safe(value):
    return escape(value, quote=False).replace("@", "@\u200b")


def details(group):
    title = safe(group["name"])
    club = safe(group["club"])
    lines = [f"<b>{title}</b>" + (f" · {club}" if club else "")]
    winner = group["winner"]
    if winner:
        lines.append(f"✅ {safe(winner['name'])} · <b>${winner['bid']}</b>")
    else:
        lines.append("➖ Без перехода")
    for bid in group["others"]:
        note = "" if bid["status"] == "outbid" else " · " + bid["reason"].lower()
        lines.append(f"↳ {safe(bid['name'])} · ${bid['bid']}{note}")
    return "\n".join(lines)


def caption(post):
    index, pages = post["page"], post["pages"]
    number = f" · {index + 1}/{len(pages)}" if len(pages) > 1 else ""
    head = (
        f"🏈 <b>Вейверы · Неделя {post['week']}</b>{number}\n"
        f"{safe(post['league'])} · Всего потрачено <b>${post['paid']} FAAB</b>"
    )
    return "\n\n".join([head, *(details(g) for g in pages[index]), "/fantasy"])


def units(s):
    # Telegram counts the rendered caption, including supplementary characters.
    plain = unescape(re.sub(r"</?b>", "", s))
    return len(plain.encode("utf-16-le")) // 2


def enqueue(room, pool, chat):
    """Freeze only the public fields. Never replay history or publish canceled bids."""
    history = room.get("waiverHistory")
    if not chat or not history:
        return
    batch = history[0]
    if batch["kind"] != "run" or not batch["rows"]:
        return
    groups = {}
    for row in batch["rows"]:
        pid = row["id"]
        if pid not in groups:
            player = pool.get(pid, {})
            team = clean(player.get("team"))
            pos = clean(player.get("pos"))
            groups[pid] = dict(
                name=clean(player.get("name")) or f"Игрок {pid}",
                team=team,
                club=" · ".join(filter(None, (pos, team))),
                winner=None,
                others=[],
            )
        offer = dict(name=clean(row["name"]), bid=row["bid"])
        if row["status"] == "won":
            groups[pid]["winner"] = offer
        else:
            groups[pid]["others"].append(
                dict(
                    offer,
                    status=row["status"],
                    reason="Игрок недоступен"
                    if row.get("reason") == "Игрок недоступен"
                    else REASONS.get(row["status"], "Заявка отклонена"),
                )
            )

    winners = [g["winner"] for g in groups.values() if g["winner"]]
    pages = [[]]
    height = length = 0
    # Keep every player together. First show the costliest successful additions.
    for group in sorted(
        groups.values(),
        key=lambda g: g["winner"]["bid"] if g["winner"] else -1,
        reverse=True,
    ):
        h = waiver_card.block_height(group)
        n = units(details(group)) + 2
        if pages[-1] and (height + h > 1250 or length + n > 780):
            pages.append([])
            height = length = 0
        pages[-1].append(group)
        height += h
        length += n
    post = dict(
        chat=chat,
        key=room["rev"],
        league=clean(room["name"]),
        week=batch["week"],
        page=0,
        pages=pages,
        count=len(batch["rows"]),
        wins=len(winners),
        paid=sum(b["bid"] for b in winners),
    )
    room.setdefault("waiverPosts", []).append(post)


class Announcer:
    def __init__(self, store, bot):
        self.store = store
        self.bot = bot
        self.busy = set()
        self.retry_at = {}

    def check(self, code, stamp, spawn):
        queue = self.store.rooms[code].get("waiverPosts")
        if not queue or code in self.busy or stamp < self.retry_at.get(code, 0):
            return
        if queue[0]["chat"] != self.store.waiver_chat:
            return
        self.busy.add(code)
        spawn(self.send(code, stamp, queue[0]))

    async def publish(self, post):
        chat, text = post["chat"], caption(post)
        # A single player with 16 very long team names may need a full text
        # message. Never drop bids or split one player's results across posts.
        if units(text) <= 1024:
            try:
                image = await asyncio.to_thread(waiver_card.render, post)
            except Exception as exc:
                LOG.warning(
                    "Fantasy: ошибка карточки вейверов (%s), отправляем текст",
                    type(exc).__name__,
                )
            else:
                try:
                    await self.bot.send_photo(
                        chat,
                        BufferedInputFile(image, filename="MEGA-waivers.png"),
                        caption=text,
                        parse_mode="HTML",
                    )
                    return
                except (TelegramBadRequest, TelegramForbiddenError):
                    LOG.warning(
                        "Fantasy: Telegram отклонил карточку вейверов, отправляем текст"
                    )
        await self.bot.send_message(
            chat,
            text,
            parse_mode="HTML",
            link_preview_options=LinkPreviewOptions(is_disabled=True),
        )

    async def send(self, code, stamp, post):
        try:
            await self.publish(post)
            self.retry_at.pop(code, None)
            # Other actions can commit during rendering or upload. Advance only
            # this page in the latest room without changing the gameplay revision.
            latest = self.store.rooms[code]
            queue = list(latest.get("waiverPosts", []))
            if not queue or (queue[0]["key"], queue[0]["page"]) != (
                post["key"],
                post["page"],
            ):
                return
            saved = dict(latest)
            if post["page"] + 1 < len(post["pages"]):
                queue[0] = dict(post, page=post["page"] + 1)
            else:
                queue.pop(0)
            if queue:
                saved["waiverPosts"] = queue
            else:
                saved.pop("waiverPosts")
            self.store.put(code, saved)
        except TelegramRetryAfter as exc:
            self.retry_at[code] = stamp + max(1, exc.retry_after)
            LOG.warning(
                "Fantasy: Telegram отложил итоги вейверов на %s с", exc.retry_after
            )
        except Exception as exc:
            self.retry_at[code] = stamp + 30
            LOG.warning(
                "Fantasy: ошибка отправки итогов вейверов (%s), повтор через 30 с",
                type(exc).__name__,
            )
        finally:
            self.busy.discard(code)
