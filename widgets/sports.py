import httpx
TTL = 30
LEAGUES = ["basketball/nba", "football/nfl"]
FOLLOW = set()   # e.g. {"BOS"} to filter; empty = all games

async def fetch():
    games = []
    async with httpx.AsyncClient(timeout=10) as c:
        for lg in LEAGUES:
            r = await c.get(f"https://site.api.espn.com/apis/site/v2/sports/{lg}/scoreboard")
            r.raise_for_status()
            for e in r.json()["events"]:
                comp = sorted(e["competitions"][0]["competitors"],
                              key=lambda t: t["homeAway"] != "away")
                teams = [{"abbr": t["team"]["abbreviation"], "score": t.get("score", "")} for t in comp]
                if FOLLOW and not FOLLOW & {t["abbr"] for t in teams}:
                    continue
                games.append({"league": lg.split("/")[1].upper(),
                              "status": e["status"]["type"]["shortDetail"],
                              "teams": teams})
    return {"games": games}
