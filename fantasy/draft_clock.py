"""Server-side pick clock. The stored deadline is always an absolute Unix time."""

from datetime import timedelta, timezone

HOUR = 3600
DAY = 24 * HOUR
MSK_OFFSET = 3 * HOUR
MOSCOW = timezone(timedelta(seconds=MSK_OFFSET))
SLOW = (2 * HOUR, 4 * HOUR, 6 * HOUR, 8 * HOUR, 12 * HOUR)
DEFAULT_NIGHT = (0, 9 * 60)  # minutes since local midnight


def current(s):
    # Settings edited during a turn apply only to the next turn.
    return s.get("turnClock", s)


def slow(s):
    return current(s)["seconds"] in SLOW


def night(s):
    return current(s).get("night")


def wake_at(window, stamp):
    """Zero outside [bedtime, wake-up). Handles windows crossing midnight."""
    if not window:
        return 0
    start, end = window
    elapsed = (stamp + MSK_OFFSET - start * 60) % DAY
    duration = (end - start) * 60 % DAY
    return stamp + duration - elapsed if elapsed < duration else 0


def _active(window, stamp):
    # Measure time in days beginning at wake-up, dropping the quiet hours.
    start, end = window
    offset = end * 60 - MSK_OFFSET
    span = (start - end) * 60 % DAY
    days, seconds = divmod(stamp - offset, DAY)
    return days * span + min(seconds, span), span, offset


def finish(window, stamp, budget):
    if not window:
        return stamp + budget
    active, span, offset = _active(window, stamp)
    days, seconds = divmod(active + budget, span)
    # A timeout exactly at bedtime is processed when the league wakes up.
    return offset + days * DAY + seconds


def remaining(s, stamp):
    due = s["deadline"]
    if not due:
        return s["left"]
    window = night(s)
    if not window:
        return max(0, due - stamp)
    return max(0, _active(window, due)[0] - _active(window, stamp)[0])


def begin(s, stamp=None):
    s["turnClock"] = dict(
        seconds=s["seconds"],
        night=s.get("night"),
        serial=current(s).get("serial", 0) + 1,
        sent=0,
    )
    s["left"] = s["seconds"] if stamp is None else 0
    s["deadline"] = finish(night(s), stamp, s["seconds"]) if stamp is not None else 0


def suspend(s):
    """Temporarily give an earlier pick its own clock during a manual pause."""
    current_clock = s.get("turnClock") or dict(
        seconds=s["seconds"], night=s.get("night"), sent=0
    )
    s["savedTurn"] = dict(clock=current_clock, left=s["left"])
    begin(s)


def restore(s, stamp):
    saved = s.pop("savedTurn")
    # New serial prevents an asynchronous DM receipt from affecting this turn.
    s["turnClock"] = dict(saved["clock"], serial=current(s)["serial"] + 1)
    if s["deadline"]:
        s.update(deadline=finish(night(s), stamp, saved["left"]), left=0)
    else:
        s["left"] = saved["left"]


def view(s, stamp):
    window = night(s)
    wake = wake_at(window, stamp)
    stop = 0
    if window and not wake:
        stop = stamp + (window[0] * 60 - stamp - MSK_OFFSET) % DAY
    return dict(
        limit=current(s)["seconds"],
        night=window,
        wake=wake,
        stop=stop,
        remaining=remaining(s, stamp),
    )
