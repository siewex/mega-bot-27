"""Разбор box-score уведомлений MTFranchiseBot (со статами топ-игроков по каждой команде).

Формат (пример реального сообщения):
    TB 27 @ CIN 21 · Week 1  (https://...)
    :mt_tb: TB Buccaneers 27 · teodossi · 1-0-0
    :mt_cin: CIN Bengals 21 · asttema · 0-1-0

    Box score
    :mt_tb: TB
    Baker Mayfield
    21/36, 250 yds, 2 TD
    Kenny Gainwell
    13 carries, 60 yds
    Ted Hurst III
    6 rec, 136 yds, 1 TD
    Vita Vea
    3 tkl, 1.5 sacks
    :mt_cin: CIN
    ... (те же 4 категории)

По каждой команде всегда 4 пары (игрок, стата) — пас/ран/приём/защита, но категорию
на всякий случай определяем по содержимому строки статы, а не по порядку.
"""
import re
from dataclasses import dataclass, field

from teams_map import TEAMS, tag

_ABBR = "|".join(sorted((re.escape(a) for a in TEAMS), key=len, reverse=True))

_HEADER_RE = re.compile(
    rf"(?P<away>{_ABBR})\s+(?P<away_score>\d{{1,3}})\s*@\s*(?P<home>{_ABBR})\s+(?P<home_score>\d{{1,3}})"
    rf"\s*·\s*(?:Pre[ -]?season\s+(?:Week\s*)?(?P<preweek>\d+)\b|Week\s*(?P<week>\d+)\b|"
    r"(?P<round>Wild[ -]?Card(?:\s+Round)?|Divisional(?:\s+Round)?|"
    r"Conference(?:\s+Championships?)?|Super[ -]?Bowl)(?![a-z]))",
    re.IGNORECASE,
)

_BOXSCORE_URL_RE = re.compile(r"\[Box score\]\((?P<url>[^)]+)\)", re.IGNORECASE)

# Team summaries precede the player stats: CHI Bears 3 · manager · 4-9-0.
# Match each summary independently, even if Discord joins them onto one line.
_TEAM_RECORD_RE = re.compile(
    rf"\b(?P<team>{_ABBR})\s+[^·\n]+?\s+\d{{1,3}}\s*·\s*[^·\n]+\s*·\s*"
    r"(?P<record>\d{1,2}-\d{1,2}-\d{1,2})(?![\d-])",
    re.IGNORECASE,
)

CATEGORY_LABELS = {"pass": "🎯 Пас", "rush": "🏃 Ран", "rec": "🙌 Приём", "def": "🛡 Защита"}


def period_label(week: str) -> str:
    """Named playoff rounds already carry a display label, not a week number."""
    if re.fullmatch(r"pre-\d+", week):
        return f"Предсезонка · Неделя {week[4:]}"
    return f"Неделя {week}" if str(week).isdigit() else week


def _header_period(header: re.Match) -> str:
    if header.group("preweek"):
        return f"pre-{header.group('preweek')}"
    if header.group("week"):
        return header.group("week")
    round_name = re.sub(r"[\s-]+", "", header.group("round").lower())
    if round_name.startswith("wildcard"):
        return "Уайлд-кард"
    if round_name.startswith("divisional"):
        return "Дивизионный раунд"
    if round_name.startswith("conference"):
        return "Финалы конференций"
    return "Супербоул"


@dataclass
class PlayerStat:
    category: str  # "pass" | "rush" | "rec" | "def"
    name: str
    line: str


@dataclass
class BoxScore:
    week: str
    away: str
    home: str
    away_score: int
    home_score: int
    away_stats: list[PlayerStat] = field(default_factory=list)
    home_stats: list[PlayerStat] = field(default_factory=list)
    box_score_url: str | None = None
    away_record: str | None = None
    home_record: str | None = None


def is_boxscore_message(raw_text: str) -> bool:
    return "box score" in raw_text.lower()


def boxscore_key(box: BoxScore) -> str:
    return f"boxscore:{box.week}:{box.away}:{box.away_score}:{box.home}:{box.home_score}"


def _guess_category(stat_line: str) -> str:
    low = stat_line.lower()
    if "carries" in low:
        return "rush"
    if "rec" in low or "receiv" in low:
        return "rec"
    if "/" in stat_line and ("yds" in low or "td" in low or "int" in low):
        return "pass"
    return "def"


def _strip_leading_emoji(line: str) -> str:
    # Discord-эмодзи в сыром тексте могут выглядеть и как <:name:id> (обычно уже вырезано
    # discord_relay._CUSTOM_EMOJI_RE до нас), и как текстовый шорткод :name: (если скопировано
    # вручную из клиента) — чистим оба варианта, плюс любой прочий небуквенный мусор спереди.
    line = re.sub(r"^:[\w]+:\s*", "", line)
    line = re.sub(r"^[^\wА-Яа-я]+", "", line)
    return line.strip()


# Копипаст из Discord иногда теряет переносы строк внутри блока статы, и все 4 игрока
# команды слипаются в одну строку без разделителей ("Baker Mayfield 21/36, 250 yds, 2 TD
# Kenny Gainwell 13 carries, 60 yds ..."). Поэтому вместо жёсткой пары "строка-имя +
# строка-стата" достаём все пары (игрок, стата) из блока целиком одним паттерном —
# работает и когда строки разделены переносами, и когда слиплись в одну.
_PLAYER_STAT_RE = re.compile(
    r"(?P<name>[A-Z][\w'.-]*(?:\s+[A-Z][\w'.-]*){0,3}?)\s+"
    r"(?P<stat>\d[^A-Z]*(?:[A-Z]{1,3}(?![a-z])[^A-Z]*)*)"
)


def _extract_player_stats(block: str) -> list[PlayerStat]:
    # MTFranchiseBot иногда оборачивает имена в markdown **bold** — звёздочки разрывают
    # связку "имя -> пробел -> цифра статы" в регэкспе, поэтому просто убираем их.
    lines = []
    for raw_line in block.splitlines():
        line = raw_line.strip().replace("*", "")
        if line.lower().startswith(("madden.tools", "data as of")):
            break
        if line:
            lines.append(line)
    # The real Discord payload has name/stat pairs. Preserve full names such as
    # A.J. Brown; the flattened fallback can mistake initials for stat acronyms.
    if len(lines) % 2 == 0 and all(
        re.match(r"^[^\d]", lines[i]) and re.match(r"^\d", lines[i + 1])
        for i in range(0, len(lines), 2)
    ):
        return [PlayerStat(_guess_category(lines[i + 1]), lines[i], lines[i + 1])
                for i in range(0, len(lines), 2)]
    joined = " ".join(lines)
    return [
        PlayerStat(category=_guess_category(m.group("stat")), name=m.group("name").strip(), line=m.group("stat").strip())
        for m in _PLAYER_STAT_RE.finditer(joined)
    ]


def _parse_one_boxscore(header: re.Match, segment: str) -> BoxScore:
    """segment — текст СТРОГО между этим заголовком и следующим (или концом сообщения),
    чтобы при нескольких играх в одном уведомлении статы одной не утекали в другую."""
    away, home = header.group("away").upper(), header.group("home").upper()
    url_m = _BOXSCORE_URL_RE.search(segment)
    box = BoxScore(
        week=_header_period(header), away=away, home=home,
        away_score=int(header.group("away_score")), home_score=int(header.group("home_score")),
        box_score_url=url_m.group("url") if url_m else None,
    )

    idx = segment.lower().find("box score")
    # Markdown and custom emoji can wrap a team name or split its words.
    # Only inspect the summary, so player stat lines cannot become records.
    summary = segment[:idx] if idx != -1 else segment
    summary = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", summary)
    summary = re.sub(r"<a?:\w+:\d+>|:\w+:", "", summary)
    summary = summary.replace("*", "").replace("__", "")
    records = {m.group("team").upper(): m.group("record") for m in _TEAM_RECORD_RE.finditer(summary)}
    box.away_record = records.get(away)
    box.home_record = records.get(home)
    if idx == -1:
        return box
    tail = segment[idx + len("box score"):]
    lines = [ln.strip() for ln in tail.splitlines() if ln.strip()]

    away_idx = home_idx = None
    for i, line in enumerate(lines):
        cleaned = _strip_leading_emoji(line).upper()
        if away_idx is None and cleaned == away:
            away_idx = i
        elif home_idx is None and cleaned == home:
            home_idx = i

    if away_idx is not None:
        end = home_idx if home_idx is not None and home_idx > away_idx else len(lines)
        box.away_stats = _extract_player_stats("\n".join(lines[away_idx + 1 : end]))
    if home_idx is not None:
        box.home_stats = _extract_player_stats("\n".join(lines[home_idx + 1 :]))

    return box


def parse_boxscore_messages(raw_text: str) -> list[BoxScore]:
    """MTFranchiseBot иногда пакует несколько игр в одно уведомление (как раньше было
    с Final scores) — находим ВСЕ заголовки и режем текст на непересекающиеся куски по
    ним, чтобы статы одной игры не утекали в соседнюю."""
    headers = list(_HEADER_RE.finditer(raw_text))
    boxes = []
    for i, header in enumerate(headers):
        end = headers[i + 1].start() if i + 1 < len(headers) else len(raw_text)
        segment = raw_text[header.end() : end]
        boxes.append(_parse_one_boxscore(header, segment))
    return boxes


def parse_boxscore(raw_text: str) -> BoxScore | None:
    """Обратная совместимость: только первая игра из уведомления. Для пачки игр
    используй parse_boxscore_messages."""
    boxes = parse_boxscore_messages(raw_text)
    return boxes[0] if boxes else None


BOXSCORE_SYSTEM_PROMPT = (
    "Ты пишешь короткий обзор матча лиги Madden NFL: 1–2 связных предложения на нормальном "
    "русском языке. Без пафоса, выдуманных слов, натужных шуток и смеха в начале. "
    "Имена и фамилии игроков пиши русскими буквами, без кавычек, в принятой спортивной "
    "транскрипции. Например: Quinshon Judkins — Куиншон Джадкинс, Taylen Green — Тэйлен Грин, "
    "Caleb Williams — Калеб Уильямс. Не переводи фамилии по смыслу: Green — Грин, а не Зелёный. "
    "Если не уверен в передаче имени, лучше опусти его и опиши результат команды, "
    "чем придумывай другое имя. Команды обозначай "
    "аббревиатурами из входных данных (например CLE и ATL), тоже без кавычек. "
    "Используй общепринятые русские термины: тачдаун, перехват, сэк, захват, вынос, приём, ярд. "
    "Не используй сокращения вроде 'тач', 'инт', 'так' и не сочиняй термины вроде 'свинкс'. "
    "Входная статистика уже подписана по-русски. Дробь у пасующего — точные передачи/попытки. "
    "Перехваты в строке пасующего — брошенные им перехваты, то есть потери, а не его успех; "
    "в строке защиты — перехваты, сделанные защитником. Не путай сэки и захваты. "
    "У выносящего и принимающего тачдауны относятся к их категории, а не к пасу. "
    "Пиши числа цифрами и связывай показатели с игроком: 'Quinshon Judkins набрал 118 ярдов "
    "на выносе и занёс тачдаун'. Не пиши 'тачдаун набрал 118 ярдов'. "
    "Не перечисляй всех: выбери 1–2 заметных результата. Не повторяй итоговый счёт. "
    "Не придумывай статистику, ход матча, решающие эпизоды и причинные связи. Например, "
    "2 захвата сами по себе не доказывают, что защитник лишил соперника шансов. "
    "Если данных мало, ограничься результатом и разницей очков. Перед выдачей проверь "
    "числа, смысл показателей и естественность русского текста. Выдай только готовый обзор."
)


def _stats_text(stats: list[PlayerStat]) -> str:
    labels = {"pass": "Пас", "rush": "Вынос", "rec": "Приём", "def": "Защита"}
    translations = {
        "yds": "ярдов", "td": "тачдаунов", "int": "перехватов",
        "tkl": "захватов", "sack": "сэков", "sacks": "сэков",
        "carries": "попыток выноса", "rec": "приёмов",
    }
    lines = []
    for stat in stats:
        line = re.sub(
            r"\b(?:yds|TD|INT|tkl|sacks?|carries|rec)\b",
            lambda match: translations[match.group().lower()], stat.line, flags=re.IGNORECASE,
        )
        lines.append(f"{labels.get(stat.category, stat.category)} — {stat.name}: {line}")
    return "\n".join(lines) or "(нет данных)"


async def generate_boxscore_blurb(llm, box: BoxScore) -> str:
    user_content = (
        f"{period_label(box.week)}: {box.away} {box.away_score} — {box.home_score} {box.home}.\n\n"
        f"{box.away}:\n{_stats_text(box.away_stats)}\n\n"
        f"{box.home}:\n{_stats_text(box.home_stats)}"
    )
    messages = [
        {"role": "system", "content": BOXSCORE_SYSTEM_PROMPT},
        {"role": "user", "content": user_content},
    ]
    return await llm.complete(messages)


def _format_team_stats(stats: list[PlayerStat]) -> list[str]:
    return [f"{CATEGORY_LABELS.get(s.category, '')}: {s.name} — {s.line}" for s in stats]


def format_boxscore_message(box: BoxScore, blurb_html: str, include_stats: bool = True) -> str:
    """include_stats=False — для подписи к фото: статы и так видны на самой картинке,
    а у подписи к фото в Telegram лимит 1024 символа (текстовое сообщение — 4096)."""
    winner = box.away if box.away_score > box.home_score else box.home
    win_score, lose_score = sorted((box.away_score, box.home_score), reverse=True)
    lines = [
        f"<b>GAME RECAP · {period_label(box.week)}</b>",
        "",
        f"{tag(box.away)} — {box.away_score}:{box.home_score} — {tag(box.home)}",
        f"Победа: {tag(winner)} ({win_score}-{lose_score})",
    ]
    records = [
        f"{team} {record}"
        for team, record in ((box.away, box.away_record), (box.home, box.home_record))
        if record is not None
    ]
    if records and include_stats:
        lines.append(f"Records: {' · '.join(records)}")
    if blurb_html.strip():
        lines += ["", blurb_html.strip()]
    if include_stats and (box.away_stats or box.home_stats):
        lines += ["", f"<b>{box.away}</b>", *_format_team_stats(box.away_stats)]
        lines += ["", f"<b>{box.home}</b>", *_format_team_stats(box.home_stats)]
    if box.box_score_url:
        lines += ["", f'<a href="{box.box_score_url}">Box Score</a>']
    return "\n".join(lines)
