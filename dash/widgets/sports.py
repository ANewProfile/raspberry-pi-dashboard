import asyncio, re, time
from datetime import datetime
import httpx

TTL = 5          # seconds while a game is live (don't go lower: unofficial API)
IDLE_TTL = 30    # seconds when nothing is live
RETRY = 15       # seconds before asking a failed league again
KEEP_PAST, KEEP_AHEAD = 3 * 86400, 10 * 86400   # hide games further away than this
FOLLOW = set()   # e.g. {"BOS"} to filter; empty = all games

# (ESPN path, menu tab, league name), most interesting first: when several games
# are live, auto mode prefers the ones nearer the top. The NBA also comes first among
# games that haven't started or are over (see w/assign.js). Path None = not on ESPN.
LEAGUES = [
    ("basketball/nba", "NBA", "NBA"),
    ("football/nfl", "NFL", "NFL"),
    (None, "UFA", "UFA"),
    ("baseball/mlb", "MLB", "MLB"),
    ("basketball/wnba", "WNBA", "WNBA"),
    ("soccer/fifa.world", "SOCCER", "World Cup"),
    ("soccer/fifa.wwc", "SOCCER", "Women's World Cup"),
    ("soccer/uefa.champions", "SOCCER", "Champions League"),
    ("soccer/eng.1", "SOCCER", "Premier League"),
    ("soccer/usa.1", "SOCCER", "MLS"),
    ("soccer/usa.nwsl", "SOCCER", "NWSL"),
    ("soccer/esp.1", "SOCCER", "La Liga"),
    ("soccer/ger.1", "SOCCER", "Bundesliga"),
    ("soccer/ita.1", "SOCCER", "Serie A"),
    ("soccer/fra.1", "SOCCER", "Ligue 1"),
    ("soccer/mex.1", "SOCCER", "Liga MX"),
    ("soccer/uefa.europa", "SOCCER", "Europa League"),
    ("soccer/uefa.euro", "SOCCER", "Euros"),
    ("soccer/conmebol.america", "SOCCER", "Copa América"),
    ("soccer/concacaf.gold", "SOCCER", "Gold Cup"),
]
ESPN = "https://site.api.espn.com/apis/site/v2/sports"
UFA = "https://www.backend.ufastats.com/web-v1/games?current"

# Entries in the play-by-play that aren't plays. They land right after a score and
# would hide it, so the last real play stays up instead.
ADMIN = re.compile(r"time-?out|two-minute|^(start|end)\b|substitution|challenge|review", re.I)

last_good = {}   # league -> games, used when that league's fetch fails
due = {}         # league -> when to ask for it again
failed = set()   # leagues whose latest fetch failed
plays = {}       # game id -> last real play
scores = {}      # game id -> {"total", "tries", "play"}: the latest scoring play

def hot(games):
    """True if a game is live or about to start."""
    now = time.time()
    return any(g["state"] == "in" or
               (g["state"] == "pre" and -3600 < g["start"] - now < 120) for g in games)

def ttl(data):
    return TTL if hot(data["games"]) else IDLE_TTL

def next_check(games):
    """Seconds until a league is worth asking for again: rarely, unless a game is near."""
    if hot(games):
        return 0
    now = time.time()
    waits = [g["start"] - now for g in games if g["state"] == "pre"]
    if any(-6 * 3600 < w <= 0 for w in waits):   # delayed start
        return 60
    return max(30, min([600] + [w - 110 for w in waits if w > 0]))

def color(team):
    """First team color that is visible on a black background."""
    for c in (team.get("color"), team.get("alternateColor")):
        try:
            r, g, b = bytes.fromhex(c)
        except (TypeError, ValueError):
            continue
        if 0.3 * r + 0.6 * g + 0.1 * b > 40:
            return f"#{c}"
    return "#888888"

def is_score(play):
    return bool(play and (play["value"] or re.search(r"touchdown|field goal good|safety", play["type"], re.I)))

def football(sit, last, teams, status):
    """Where the ball is. `ball` is yards from the home team's goal line (0-100)."""
    f = {"ball": None, "poss": None, "first": None, "red": False, "drive": None,
         "text": "Halftime" if status == "STATUS_HALFTIME" else ""}
    ids = [t["tid"] for t in teams]
    ball, down, poss = sit.get("yardLine"), sit.get("down") or 0, sit.get("possession")
    # after a score and before a kickoff the position is a leftover, so don't show it
    if f["text"] or poss not in ids or not 1 <= down <= 4 or ball is None or is_score(last):
        return f
    side = ids.index(poss)                    # 0 = away, attacks the home goal (0)
    togo = ball if side == 0 else 100 - ball  # yards to a touchdown
    if not 0 < togo < 100:
        return f
    dist = sit.get("distance") or 0
    text = [sit.get("downDistanceText") or "", f"{togo} yd{'s' * (togo != 1)} to a TD"]
    if togo <= 38:
        text.append(f"{togo + 17}-yd FG range")   # 10 for the end zone, 7 for the snap
    first = ball - dist if side == 0 else ball + dist
    f.update(ball=ball, poss=side, red=togo <= 20, text=" · ".join(filter(None, text)),
             first=first if dist and 0 < first < 100 else None)
    start = (((sit.get("lastPlay") or {}).get("drive") or {}).get("start") or {}).get("yardLine")
    team = ((sit.get("lastPlay") or {}).get("team") or {}).get("id")
    if start is not None and team == poss:
        f["drive"] = start
    return f

def baseball(sit):
    if sit.get("outs") is None:
        return ""
    on = [n for k, n in (("onFirst", "1st"), ("onSecond", "2nd"), ("onThird", "3rd")) if sit.get(k)]
    bases = "bases loaded" if len(on) == 3 else f"runner{'s' * (len(on) > 1)} on {' & '.join(on)}" if on else "bases empty"
    outs = sit["outs"]
    return f"{outs} out{'s' * (outs != 1)} · {sit.get('balls', 0)}-{sit.get('strikes', 0)} count · {bases}"

def soccer_event(d, ids):
    who = ", ".join(a.get("shortName", "") for a in d.get("athletesInvolved") or [])
    kind = (d.get("type") or {}).get("text", "")
    tid = (d.get("team") or {}).get("id")
    text = " ".join(filter(None, [(d.get("clock") or {}).get("displayValue"), kind, f"({who})" if who else ""]))
    return {"id": text, "text": text, "type": kind, "value": d.get("scoreValue") or 0,
            "team": ids.index(tid) if tid in ids else None}

def parse(path, sport, league, rank, e):
    comp = e["competitions"][0]
    sides = sorted(comp["competitors"], key=lambda t: t["homeAway"] != "away")
    state = e["status"]["type"]["state"]   # pre | in | post
    gid = f"{path}:{e['id']}"
    teams = []
    for t in sides:
        score = str(t.get("score", ""))
        teams.append({"tid": t["team"].get("id"),
                      "abbr": t["team"].get("abbreviation") or t["team"].get("shortDisplayName", "?"),
                      "name": t["team"].get("shortDisplayName", ""),
                      "color": color(t["team"]),
                      "score": int(score) if state != "pre" and score.isdigit() else None})
    ids = [t["tid"] for t in teams]
    sit = comp.get("situation") or {}
    last = scored = None
    covered = False   # the newest entry isn't a real play
    if sport == "SOCCER":
        events = [d for d in comp.get("details") or [] if not d.get("shootout")]
        last = soccer_event(events[-1], ids) if events else None
        goals = [d for d in events if d.get("scoringPlay")]
        scored = soccer_event(goals[-1], ids)["text"] if goals else None
    elif sit.get("lastPlay"):
        p = sit["lastPlay"]
        tid = (p.get("team") or {}).get("id")
        last = {"id": p.get("id"), "text": (p.get("text") or "").strip(),
                "type": (p.get("type") or {}).get("text", ""),
                "value": p.get("scoreValue") or 0,
                "team": ids.index(tid) if tid in ids else None}
        covered = not last["text"] or bool(ADMIN.search(last["type"]))
        if covered:
            last = plays.get(gid)
        else:
            plays[gid] = last
    game = {"id": gid, "sport": sport, "league": league, "rank": rank, "state": state,
            "start": datetime.fromisoformat(e["date"].replace("Z", "+00:00")).timestamp(),
            "status": e["status"]["type"]["shortDetail"], "teams": teams, "last": last,
            "scored": scored, "covered": covered, "field": None, "note": ""}
    if state == "in" and sport == "NFL":
        game["field"] = football(sit, last, teams, e["status"]["type"].get("name"))
    elif state == "in" and sport == "MLB":
        game["note"] = baseball(sit)
    return game

async def add_score(c, path, g):
    """Look up the latest scoring play, only when the score has changed."""
    total = [t["score"] or 0 for t in g["teams"]]
    if not any(total):
        return
    # a score from before we started watching is old news, not the latest play
    s = scores.setdefault(g["id"], {"total": None, "tries": 0, "play": None, "old": total})
    if s["total"] != total:
        s.update(total=total, tries=0)
    if s["tries"] < 6:   # the summary can lag the scoreboard by a few polls
        s["tries"] += 1
        try:
            r = await c.get(f"{ESPN}/{path}/summary", params={"event": g["id"].split(":")[1]})
            r.raise_for_status()
            d = r.json()
            found = d.get("scoringPlays") or [p for p in d.get("plays") or [] if p.get("scoringPlay")]
            if found:
                p = found[-1]
                tid, ids = (p.get("team") or {}).get("id"), [t["tid"] for t in g["teams"]]
                kind = p.get("alternativeType") or p.get("type") or {}
                period, clock = p.get("period") or {}, (p.get("clock") or {}).get("displayValue")
                when = f"{clock} Q{period.get('number')}" if clock else \
                       f"{period.get('type', '')} {period.get('number', '')}".strip()
                s["play"] = {"id": p.get("id"), "text": (p.get("text") or "").strip(),
                             "type": kind.get("text", ""), "value": p.get("scoreValue") or 0,
                             "team": ids.index(tid) if tid in ids else None, "when": when}
                if [p.get("awayScore"), p.get("homeScore")] == total:
                    s["tries"] = 6   # up to date, stop asking
        except (httpx.HTTPError, ValueError):
            pass   # nice to have; keep the scoreboard going
    p = s["play"]
    if not p:
        return
    who = g["teams"][p["team"]]["abbr"] + " " if p["team"] is not None else ""
    g["scored"] = f"{who}{p['text']} ({p['when']})"
    if g["covered"] and s["tries"] == 6 and total != s["old"] and s.get("shown") != p["id"]:
        plays[g["id"]] = p   # the score itself never made it onto the scoreboard feed
        s["shown"] = p["id"]
        g["last"] = p
        if g["field"]:
            g["field"].update(ball=None, poss=None, first=None, drive=None, red=False, text="")

def parse_ufa(rank, g):
    start = datetime.fromisoformat(g["startTimestamp"].replace("Z", "+00:00"))
    ts, now, status = start.timestamp(), time.time(), g.get("status") or ""
    if re.search(r"final", status, re.I) or now - ts > 8 * 3600:
        state = "post"
    elif ts > now or re.search(r"upcoming|sched|postpon|cancel|delay", status, re.I):
        state = "pre"
    else:
        state = "in"
    abbrs = g["gameID"].split("-")[3:]   # 2026-08-28-MIN-OAK
    teams = []
    for i, side in enumerate(("away", "home")):
        city = g.get(f"{side}TeamCity") or ""
        teams.append({"tid": g.get(f"{side}TeamID"),
                      "abbr": abbrs[i] if len(abbrs) == 2 and abbrs[0].isupper() else city[:3].upper(),
                      "name": g.get(f"{side}TeamName") or "", "color": ("#4a90e2", "#f58426")[i],
                      "score": g.get(f"{side}Score") if state != "pre" else None})
    if state == "pre" and not re.search(r"postpon|cancel|delay", status, re.I):
        status = start.astimezone().strftime("%-m/%-d - %-I:%M %p")
    return {"id": f"ufa:{g['gameID']}", "sport": "UFA", "league": "UFA", "rank": rank, "state": state,
            "start": ts, "status": status, "teams": teams, "last": None, "scored": None,
            "covered": False, "field": None, "note": ""}

async def league_games(c, rank, path, sport, league):
    r = await c.get(f"{ESPN}/{path}/scoreboard" if path else UFA)
    r.raise_for_status()
    if not path:
        return [parse_ufa(rank, g) for g in r.json()["games"]]
    games = [parse(path, sport, league, rank, e) for e in r.json().get("events", [])]
    if sport in ("NFL", "MLB"):
        await asyncio.gather(*(add_score(c, path, g) for g in games if g["state"] == "in"))
    return games

async def fetch():
    now = time.time()
    ask = [(rank, *l) for rank, l in enumerate(LEAGUES) if now >= due.get(l[2], 0)]
    async with httpx.AsyncClient(timeout=6) as c:
        results = await asyncio.gather(*(league_games(c, *l) for l in ask), return_exceptions=True)
    for (*_, league), r in zip(ask, results):
        if isinstance(r, BaseException):
            failed.add(league)
            due[league] = now + (0 if hot(last_good.get(league, [])) else RETRY)
        else:
            failed.discard(league)
            last_good[league] = r
            # UFA is a small site, so go easier on it
            due[league] = now + max(next_check(r), 15 if league == "UFA" else 0)
    if not last_good:
        raise next((r for r in results if isinstance(r, BaseException)), RuntimeError("no scores yet"))
    games = [g for l in LEAGUES for g in last_good.get(l[2], [])
             if g["state"] == "in" or -KEEP_PAST < g["start"] - now < KEEP_AHEAD]
    live = {g["id"] for gs in last_good.values() for g in gs}
    for memory in (plays, scores):
        for gid in memory.keys() - live:
            del memory[gid]
    if FOLLOW:
        games = [g for g in games if FOLLOW & {t["abbr"] for t in g["teams"]}]
    # "poll" tells the browser how many seconds to wait before asking again
    return {"games": games, "stale": sorted(failed), "poll": 3 if hot(games) else 15}
