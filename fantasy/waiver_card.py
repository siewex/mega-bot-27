"""Render one page of the Telegram waiver report using the bot's bundled assets."""

import re
from functools import lru_cache
from io import BytesIO

from PIL import Image, ImageDraw, ImageFont

from .report import BASE

MINT = "#57f4d0"
WHITE = "#f4f7ff"
MUTED = "#a9bad4"
GOLD = "#ffcf74"
BG = "#0a1121"
ROW = 62


def block_height(group):
    return 168 + ROW * len(group["others"])


def logo(image, team, y):
    if not re.fullmatch("[A-Z]{2,3}", team):
        return
    filename = BASE.parent / "logos" / (("ARI" if team == "AZ" else team) + ".png")
    try:
        with Image.open(filename) as src:
            badge = src.convert("RGBA")
    except OSError:
        return
    badge = badge.crop(badge.getbbox())
    badge.thumbnail((92, 75), Image.Resampling.LANCZOS)
    image.paste(badge, (115 - badge.width // 2, y + 56 - badge.height // 2), badge)


def render(post):
    index, pages = post["page"], post["pages"]
    groups = pages[index]
    height = 292 + sum(map(block_height, groups)) + 15
    image = Image.new("RGB", (1080, height), BG)
    draw = ImageDraw.Draw(image)

    @lru_cache(maxsize=32)
    def face(size, style):
        if style == "Anton":
            return ImageFont.truetype(str(BASE / "Anton-Regular.ttf"), size)
        font = ImageFont.truetype(str(BASE / "Roboto.ttf"), size)
        try:
            font.set_variation_by_name(style)
        except (ValueError, OSError):
            pass
        return font

    def text(x, y, value, size, color=WHITE, style="Bold", width=960, align="l"):
        font = face(size, style)
        if font.getlength(value) > width:
            font = face(max(23, int(size * width / font.getlength(value))), style)
            while font.getlength(value) > width and len(value) > 2:
                value = value[:-2] + "…"
        draw.text((x, y), value, font=font, fill=color, anchor=align + "m")

    # League masthead and totals refer to the entire run, including on later pages.
    for x in (48, 69, 90):
        draw.polygon([(x, 65), (x + 13, 65), (x + 26, 27), (x + 13, 27)], fill=MINT)
    text(138, 46, "MEGA FANTASY", 38, MINT, "Anton")
    suffix = f"    {index + 1}/{len(pages)}" if len(pages) > 1 else ""
    text(1030, 47, post["league"] + suffix, 32, MUTED, "Medium", 595, "r")
    text(46, 130, "Итоги вейверов", 70, WHITE, "Black")
    draw.rounded_rectangle((785, 99, 1032, 163), 32, fill="#192943")
    text(909, 131, f"НЕДЕЛЯ {post['week']}", 30, MINT, align="m")

    for x, label, value, limit in (
        (51, "Заявок", str(post["count"]), 285),
        (346, "Переходов", str(post["wins"]), 310),
        (706, "Списано", "$" + str(post["paid"]), 336),
    ):
        text(x, 227, label, 33, MUTED, "Medium")
        shift = int(face(33, "Medium").getlength(label)) + 19
        text(
            x + shift,
            226,
            value,
            44,
            MINT if x == 706 else WHITE,
            "Black",
            limit - shift,
        )
    for x in (288, 653):
        draw.line((x, 207, x, 248), "#33405a", 2)

    y = 290
    for group in groups:
        winner = group["winner"]
        end = y + block_height(group) - 17
        draw.rounded_rectangle(
            (32, y, 1048, end), 26, fill="#152239", outline="#263650", width=2
        )
        logo(image, group["team"], y)
        text(115, y + 116, group["club"], 25, MUTED, width=136, align="m")
        draw.line((195, y + 28, 195, y + 123), "#35435c", 2)
        text(227, y + 48, group["name"], 44, WHITE, "ExtraBold", 593)
        if winner:
            draw.ellipse((227, y + 88, 261, y + 122), fill=MINT)
            draw.line([(235, y + 105), (242, y + 112), (254, y + 99)], BG, 4)
            text(276, y + 105, winner["name"], 37, MINT, width=540)
            text(1007, y + 75, "$" + str(winner["bid"]), 61, MINT, "Anton", 170, "r")
        else:
            text(227, y + 105, "Без перехода", 35, GOLD)
            text(1007, y + 75, "—", 48, MUTED, align="r")
        if group["others"]:
            draw.line((64, y + 141, 1014, y + 141), "#31405b", 2)
        for i, offer in enumerate(group["others"]):
            line = y + 177 + ROW * i
            color = MUTED if offer["status"] == "outbid" else GOLD
            draw.ellipse((78, line - 5, 88, line + 5), fill=color)
            text(110, line, offer["name"], 32, WHITE, "Medium", 404)
            text(543, line, offer["reason"], 28, color, "Medium", 322)
            text(1007, line, "$" + str(offer["bid"]), 34, WHITE, width=125, align="r")
        y = end + 17
    buf = BytesIO()
    image.save(buf, format="PNG")
    return buf.getvalue()
