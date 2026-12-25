import asyncio, time
from datetime import datetime
import httpx

TTL = 5          # seconds while a game is live (don't go lower: unofficial API)
IDLE_TTL = 30    # seconds when nothing is live
LEAGUES = ["basketball/nba", "football/nfl"]
FOLLOW = set()   # e.g. {"BOS"} to filter; empty = all games
last_good = {}   # league -> games, used when that league's fetch fails

def hot(games):
    """True if a game is live or about to start."""
    now = time.time()
    return any(g["state"] == "in" or
               (g["state"] == "pre" and -3600 < g["start"] - now < 120) for g in games)

def ttl(data):
    return TTL if hot(data["games"]) else IDLE_TTL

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

def parse(league, e):
    comp = e["competitions"][0]
    sides = sorted(comp["competitors"], key=lambda t: t["homeAway"] != "away")
    state = e["status"]["type"]["state"]   # pre | in | post
    teams = []
    for t in sides:
        score = str(t.get("score", ""))
        teams.append({"abbr": t["team"]["abbreviation"],
                      "name": t["team"].get("shortDisplayName", ""),
                      "color": color(t["team"]),
                      "score": int(score) if state != "pre" and score.isdigit() else None})
    last = None
    play = (comp.get("situation") or {}).get("lastPlay")
    if play:
        ids = [t.get("id") for t in sides]
        team = (play.get("team") or {}).get("id")
        last = {"id": play.get("id"), "text": (play.get("text") or "").strip(),
                "type": (play.get("type") or {}).get("text", ""),
                "value": play.get("scoreValue") or 0,
                "team": ids.index(team) if team in ids else None}
    return {"id": f"{league}:{e['id']}", "league": league, "state": state,
            "start": datetime.fromisoformat(e["date"].replace("Z", "+00:00")).timestamp(),
            "status": e["status"]["type"]["shortDetail"], "teams": teams, "last": last}

async def league_games(c, path):
    r = await c.get(f"https://site.api.espn.com/apis/site/v2/sports/{path}/scoreboard")
    r.raise_for_status()
    league = path.split("/")[1].upper()
    return [parse(league, e) for e in r.json()["events"]]

async def fetch():
    async with httpx.AsyncClient(timeout=6) as c:
        results = await asyncio.gather(*(league_games(c, p) for p in LEAGUES),
                                       return_exceptions=True)
    if all(isinstance(r, BaseException) for r in results):
        raise results[0]
    games, stale = [], []
    for path, r in zip(LEAGUES, results):
        if isinstance(r, BaseException):
            stale.append(path.split("/")[1].upper())
        else:
            last_good[path] = r
        games += last_good.get(path, [])
    if FOLLOW:
        games = [g for g in games if FOLLOW & {t["abbr"] for t in g["teams"]}]
    # "poll" tells the browser how many seconds to wait before asking again
    return {"games": games, "stale": stale, "poll": 3 if hot(games) else 15}
