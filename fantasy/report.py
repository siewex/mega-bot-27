"""Render the league's weekly awards using bundled fonts."""

from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

BASE = Path(__file__).parent.parent / "prime_time"


def card(name, result):
    width = 1080
    h = 245 + 128 * len(result["awards"])
    im = Image.new("RGB", (width, h), "#0c1220")
    draw = ImageDraw.Draw(im)
    mint = "#53f4d0"

    def line(x, y, s, size=34, color="white", space=910, anchor="la", font="Roboto"):
        ft = ImageFont.truetype(str(BASE / (font + ".ttf")), size)
        if font == "Roboto":
            try:
                ft.set_variation_by_name("Bold")
            except (ValueError, OSError):
                pass
        s = " ".join(s.split())
        while draw.textlength(s, font=ft) > space and len(s) > 2:
            s = s[:-2] + "…"
        draw.text((x, y), s, font=ft, fill=color, anchor=anchor)

    for x in (56, 83, 110):
        draw.polygon([(x, 89), (x + 18, 89), (x + 33, 39), (x + 15, 39)], fill=mint)
    line(158, 32, "MEGA FANTASY", 48, mint, font="Anton-Regular")
    line(1024, 44, name, 33, space=490, anchor="ra")
    line(56, 121, "Итоги недели " + str(result["week"]), 54)
    for i, (label, who, value) in enumerate(result["awards"]):
        y = 221 + i * 128
        draw.rounded_rectangle(
            (40, y, 1040, y + 113), 20, fill="#18333a" if not i else "#172237"
        )
        line(66, y + 12, label.upper(), 23, mint)
        line(66, y + 48, who, 37, space=654)
        line(1010, y + 47, value, 36, space=287, anchor="ra")
    output = BytesIO()
    im.save(output, format="PNG")
    return output.getvalue()
