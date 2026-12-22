"""Fantasy playoffs use the final weeks of the Madden regular season."""


def spots(s):
    return s.get("playoffTeams") or min(4, s["n"])


def first(s):
    return s["end"] - {2: 0, 4: 1, 6: 2, 8: 2}[spots(s)]


def matchups(s, seeds):
    size = spots(s)
    week = s["week"]
    if week < first(s):
        return None
    if week == first(s):
        field = seeds[:size]
        if size == 6:
            field = field[2:]
    else:
        field = list(s["results"][-1]["winners"])
        if size == 6 and week == s["end"] - 1:
            field.extend(seeds[:2])
        if len(field) > 2:
            field.sort(key=seeds.index)
    return [[field[i], field[-1 - i]] for i in range(len(field) // 2)]
