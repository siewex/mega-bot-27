"""Карточка MEGA Prime Time. Стадион, плашки и шрифты находятся в prime_time/."""
import io
import re
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageChops, ImageColor, ImageDraw, ImageFilter, ImageFont, ImageOps

from boxscore import _guess_category, period_label

TEAM_COLORS: dict[str, tuple[str, str]] = {
    "PIT": ("#101820", "#FFB612"),
    "CIN": ("#000000", "#FB4F14"),
    "CLE": ("#311D00", "#FF3C00"),
    "BAL": ("#241773", "#9E7C0C"),
    "NE": ("#002244", "#C60C30"),
    "MIA": ("#008E97", "#FC4C02"),
    "BUF": ("#00338D", "#C60C30"),
    "NYJ": ("#125740", "#FFFFFF"),
    "TEN": ("#0C2340", "#4B92DB"),
    "IND": ("#002C5F", "#A2AAAD"),
    "HOU": ("#03202F", "#A71930"),
    "JAX": ("#101820", "#D7A22A"),
    "LV": ("#000000", "#A5ACAF"),
    "DEN": ("#002244", "#FB4F14"),
    "LAC": ("#0080C6", "#FFC20E"),
    "KC": ("#E31837", "#FFB81C"),
    "MIN": ("#4F2683", "#FFC62F"),
    "DET": ("#0076B6", "#B0B7BC"),
    "CHI": ("#0B162A", "#C83803"),
    "GB": ("#203731", "#FFB612"),
    "PHI": ("#004C54", "#A5ACAF"),
    "NYG": ("#0B2265", "#A71930"),
    "WAS": ("#5A1414", "#FFB612"),
    "DAL": ("#041E42", "#869397"),
    "ATL": ("#A71930", "#000000"),
    "TB": ("#D50A0A", "#34302B"),
    "CAR": ("#0085CA", "#101820"),
    "NO": ("#101820", "#D3BC8D"),
    "SEA": ("#002244", "#69BE28"),
    "SF": ("#AA0000", "#B3995D"),
    "LAR": ("#003594", "#FFA300"),
    "AZ": ("#97233F", "#FFFFFF"),
    "ARI": ("#97233F", "#FFFFFF"),
}

TEAM_NAMES: dict[str, str] = {
    "PIT": "STEELERS", "CIN": "BENGALS", "CLE": "BROWNS", "BAL": "RAVENS",
    "NE": "PATRIOTS", "MIA": "DOLPHINS", "BUF": "BILLS", "NYJ": "JETS",
    "TEN": "TITANS", "IND": "COLTS", "HOU": "TEXANS", "JAX": "JAGUARS",
    "LV": "RAIDERS", "DEN": "BRONCOS", "LAC": "CHARGERS", "KC": "CHIEFS",
    "MIN": "VIKINGS", "DET": "LIONS", "CHI": "BEARS", "GB": "PACKERS",
    "PHI": "EAGLES", "NYG": "GIANTS", "WAS": "COMMANDERS", "DAL": "COWBOYS",
    "ATL": "FALCONS", "TB": "BUCCANEERS", "CAR": "PANTHERS", "NO": "SAINTS",
    "SEA": "SEAHAWKS", "SF": "49ERS", "LAR": "RAMS", "AZ": "CARDINALS", "ARI": "CARDINALS",
}

# Stadium floodlight colors, deliberately brighter than the teams' dark jerseys.
LIGHTS = {
    "PIT": "FFB612", "CIN": "F45F17", "CLE": "F46021", "BAL": "7738CF",
    "NE": "155EB6", "MIA": "00A8AD", "BUF": "2355DB", "NYJ": "008660",
    "TEN": "3D84C9", "IND": "135DBC", "HOU": "0C528F", "JAX": "008987",
    "LV": "718296", "DEN": "FF5B12", "LAC": "008BD1", "KC": "D20628",
    "MIN": "7133B0", "DET": "007EC7", "CHI": "1A4780", "GB": "107953",
    "PHI": "008285", "NYG": "1445AC", "WAS": "A41845", "DAL": "214F93",
    "ATL": "BD152F", "TB": "D31D18", "CAR": "0085CA", "NO": "BC9D60",
    "SEA": "397DAD", "SF": "B1151F", "LAR": "164ACE", "ARI": "AF1C40",
}

ROOT = Path(__file__).resolve().parent
ASSETS = ROOT / "prime_time"
WIDTH, CENTER, BOARD, ROW = 1440, 720, 535, 143
GOLD, WHITE, PANEL = "#ffce35", "#ffffff", "#0b111e"
RESAMPLE = Image.Resampling.LANCZOS


@lru_cache(maxsize=3)
def _art(name):
    with Image.open(ASSETS / (name + ".png")) as asset:
        return asset.convert("RGB")


@lru_cache(maxsize=32)
def _font(size, weight, width, display):
    path = ASSETS / ("Anton-Regular.ttf" if display else "Roboto.ttf")
    font = ImageFont.truetype(str(path), 2 * size)
    if not display:
        try:
            font.set_variation_by_axes([weight, width])
        except (AttributeError, OSError, ValueError):
            # Some FreeType builds lack variable font support.
            return ImageFont.truetype(str(ROOT / "fonts" / "PTSans-Bold.ttf"), 2 * size)
    return font


def _text(image, x, y, value, size, color=WHITE, *, weight=700, width=100,
          align="center", max_width=700, tracking=0, display=False,
          stretch=1.0, score=False):
    """Fit the ink rather than the font's em box, including accents and descenders."""
    s = " ".join(str(value).split())
    if not s:
        return
    if len(s) > 160:
        s = s[:159] + "…"
    font = _font(size, weight, width, display)
    pad = size * 2
    w = round(font.getlength(s) + 2 * pad + 2 * max(0, tracking) * len(s))
    mask = Image.new("L", (w, 3 * pad))
    draw = ImageDraw.Draw(mask)
    if tracking:
        pos = pad
        for char in s:
            draw.text((round(pos), pad), char, font=font, fill=255)
            pos += font.getlength(char) + tracking * 2
    else:
        draw.text((pad, pad), s, font=font, fill=255)
    bounds = mask.getbbox()
    if not bounds:
        return
    mask = mask.crop(bounds)
    target = mask.width * stretch / 2
    # Compress moderately long names horizontally. Reduce the height too for outliers.
    factor = 1.0 if score else min(1.0, max(0.65, 1.3 * max_width / target))
    fw = max(1, round(min(target, max_width)))
    fh = 206 if score else max(1, round(mask.height * factor / 2))
    mask = mask.resize((fw, fh), RESAMPLE)
    left = x - {"left": 0, "center": fw // 2, "right": fw}[align]
    top = y - fh // 2
    if score:
        _shadow(image, mask, left, top, 11)
        color = ImageOps.colorize(Image.linear_gradient("L").resize(mask.size), WHITE, "#e5ecf7")
    image.paste(color, (left, top, left + fw, top + fh), mask)


def _shadow(image, mask, x, y, radius):
    pad = radius * 3
    shadow = ImageOps.expand(mask, pad).filter(ImageFilter.GaussianBlur(radius))
    shadow = shadow.point(lambda v: v // 2)
    x, y = x - pad, y - pad + radius // 2
    image.paste("#020413", (x, y, x + shadow.width, y + shadow.height), shadow)


def _match_colors(away, home):
    def distance(a, b):
        return sum((p - q) ** 2 for p, q in zip(a, b))

    def secondary(team):
        color = TEAM_COLORS.get(team, (None, "#A5ACAF"))[1]
        if color in ("#101820", "#000000", "#34302B"):
            return (69, 82, 103)  # graphite appears black under the stadium lights
        if color == "#FFFFFF":
            return (158, 176, 195)
        return ImageColor.getrgb(color)

    a, b = [ImageColor.getrgb("#" + LIGHTS.get(t, "586583")) for t in (away, home)]
    if distance(a, b) < 95 ** 2:
        if distance(a, secondary(home)) >= 95 ** 2:
            b = secondary(home)
        elif distance(secondary(away), b) >= 95 ** 2:
            a = secondary(away)
        else:
            b = (138, 150, 166)
    return a, b


def _palette(tint):
    light = tuple(min(255, v + 105) for v in tint)
    if tint == (21, 94, 182):
        light = (124, 199, 255)
    elif tint == (210, 6, 40):
        light = (255, 114, 111)
    return tint, light


def _stadium(image, colors):
    # The three channels store the intensity of the jersey color, the lights and
    # the neutral layer. Recolor both halves with lookup tables, no NumPy at runtime.
    texture = _art("stadium")
    for pos, color in enumerate(colors):
        x = pos * CENTER
        base, lamps, neutral = texture.crop((x, 0, x + CENTER, 440)).split()
        tint, light = _palette(color)
        rgb = []
        for i, bias in enumerate((-8, -2, 9)):
            body = base.point(lambda v: v * tint[i] / 160)
            glow = lamps.point(lambda v: v * light[i] / 60)
            channel = ImageChops.add(ImageChops.add(body, glow), neutral, offset=bias)
            rgb.append(channel)
        image.paste(Image.merge("RGB", rgb), (x, 88))
    # Smooth the center seam without blurring the actual lights.
    bridge = image.crop((CENTER - 40, 88, CENTER + 40, 528))
    bridge = bridge.filter(ImageFilter.GaussianBlur(12))
    blend = Image.new("L", (80, 1))
    blend.putdata([round(255 * (1 - abs(i - 40) / 40)) for i in range(80)])
    image.paste(bridge, (CENTER - 40, 88), blend.resize(bridge.size))


def _logo(image, team, x):
    try:
        # Only known abbreviations can be used to address files on disk.
        if team not in TEAM_NAMES:
            raise ValueError("Unknown team")
        with Image.open(ROOT / "logos" / (team + ".png")) as asset:
            logo = asset.convert("RGBA")
        bounds = logo.getchannel("A").getbbox()
        if not bounds:
            raise ValueError("Empty logo")
        logo = logo.crop(bounds)
    except (OSError, ValueError):
        _text(image, x, 277, team, 112, display=True, max_width=310)
        return
    scale = min(342 / logo.width, 206 / logo.height)
    logo = logo.resize((max(1, round(logo.width * scale)), max(1, round(logo.height * scale))), RESAMPLE)
    xx, yy = x - logo.width // 2, 277 - logo.height // 2
    alpha = logo.getchannel("A")
    _shadow(image, alpha, xx, yy, 16)
    _shadow(image, alpha, xx, yy, 4)
    image.paste(logo, (xx, yy), alpha)


def _team(image, side, team, score, record, color):
    _logo(image, team, [207, 1233][side])
    _text(image, [531, 909][side], 277, score, 236, display=True, score=True,
          stretch=1.1, max_width=251, tracking=1)
    cx = [353, 1087][side]
    _text(image, cx, 429 if record else 454, TEAM_NAMES.get(team, team),
          50, display=True, stretch=1.33, tracking=1.5, max_width=625)
    if record:
        _text(image, cx, 485, record, 36, "#d0dbec", weight=600, tracking=2, max_width=570)
    accent = {(21, 94, 182): "#478ffb", (210, 6, 40): "#ff304d"}.get(color)
    if not accent:
        accent = tuple(min(255, c + 32) for c in color)
    x = side * CENTER
    ImageDraw.Draw(image).rectangle((x, 528, x + CENTER-1, BOARD-1), fill=accent)


def _stats(items):
    result = {}
    for name, line in items or []:
        cat = _guess_category(line)
        if re.search(r"\b(?:carry|car|att)\b", line, re.I) and "/" not in line:
            cat = "rush"
        if re.search(r"\b(?:reception|catch|catches)\b", line, re.I):
            cat = "rec"
        result.setdefault(cat, (name, line))
    return result


def _stat_line(line):
    s = re.sub(r"\b(?:carries|carry)\b", "CAR", line, flags=re.I)
    s = re.sub(r"\b(?:receptions?|catch|catches)\b", "REC", s, flags=re.I)
    s = re.sub(r"\b(?:yards?|yd)\b", "YDS", s, flags=re.I)
    s = re.sub(r"\btackles?\b", "TKL", s, flags=re.I)
    return re.sub(r"\s*,\s*", "  ·  ", s.upper())


def _rows(image, categories, rows):
    draw = ImageDraw.Draw(image)
    for n, (index, key) in enumerate(rows):
        y = BOARD + n * ROW
        badge = _art("categories").crop((0, index * ROW, 198, (index + 1) * ROW))
        image.paste(badge, (CENTER - 99, y))
        if n:
            draw.line((44, y, WIDTH-44, y), fill="#2b3443", width=1)
        for side, data in enumerate(categories):
            x = [580, 860][side]
            align = ["right", "left"][side]
            if key not in data:
                _text(image, x, y+71, "—", 41, "#71819a", align=align)
                continue
            name, line = data[key]
            _text(image, x, y+47, name, 45, weight=750, align=align, max_width=542)
            s = _stat_line(line)
            if len(s) > 32:
                s = s.replace("  ·  ", " · ")
            _text(image, x, y+99, s, 34, "#c1cde0", weight=560, width=90,
                  align=align, max_width=542)
    if rows:
        last = BOARD + len(rows) * ROW
        draw.rectangle((CENTER-99, last, CENTER+98, image.height-1), fill="#101929")


def render_scorecard(
    week: str, away: str, home: str, away_score: int, home_score: int,
    away_stats: list[tuple[str, str]] | None = None,
    home_stats: list[tuple[str, str]] | None = None,
    away_record: str | None = None,
    home_record: str | None = None,
) -> bytes:
    """Return a self-contained PNG. No network calls, player data or images shared across games."""
    away, home = ("ARI" if t.upper() == "AZ" else t.upper() for t in (away, home))
    teams = (_stats(away_stats), _stats(home_stats))
    rows = [(i, k) for i, k in enumerate(("pass", "rush", "rec", "def"))
            if any(k in side for side in teams)]
    height = BOARD + (ROW * len(rows) + 13 if rows else 0)
    image = Image.new("RGB", (WIDTH, height), PANEL)
    image.paste(_art("header"), (0, 0))
    if week and week != "?":
        _text(image, 1392, 44, period_label(str(week)).upper(), 29, "#f1f5ff",
              align="right", tracking=1.7, max_width=776)
    colors = _match_colors(away, home)
    _stadium(image, colors)
    _team(image, 0, away, away_score, away_record, colors[0])
    _team(image, 1, home, home_score, home_record, colors[1])
    draw = ImageDraw.Draw(image)
    draw.polygon([(659, 123), (795, 123), (783, 165), (647, 165)], fill=GOLD)
    _text(image, CENTER, 144, "FINAL", 28, "#0b1020", tracking=3, weight=800)
    draw.line((CENTER, 194, CENTER, 359), fill="#63748a", width=1)
    if home_score != away_score:
        sign = 1 if home_score > away_score else -1
        draw.polygon([(CENTER-7*sign, 262), (CENTER+13*sign, 278),
                      (CENTER-7*sign, 294)], fill=GOLD)
    _rows(image, teams, rows)
    buf = io.BytesIO()
    image.save(buf, format="PNG", compress_level=3)
    return buf.getvalue()
