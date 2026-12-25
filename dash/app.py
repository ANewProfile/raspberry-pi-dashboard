import asyncio, importlib, pkgutil, time
from fastapi import FastAPI, HTTPException, Response
from fastapi.staticfiles import StaticFiles
import widgets

REG = {m.name: importlib.import_module(f"widgets.{m.name}")
       for m in pkgutil.iter_modules(widgets.__path__)}
RETRY = 10  # max seconds to wait before retrying a failed fetch
cache = {}  # name -> (timestamp of last attempt, data, error)
locks = {}  # name -> lock, so concurrent requests share one upstream fetch

app = FastAPI()

@app.get("/api")
def names():
    return sorted(REG)

@app.get("/api/{name}")
async def get(name: str, response: Response):
    mod = REG.get(name)
    if not mod:
        raise HTTPException(404)
    async with locks.setdefault(name, asyncio.Lock()):
        ts, data, err = cache.get(name, (0, None, None))
        # widgets may define ttl(data) to vary freshness; otherwise TTL applies
        ttl = mod.ttl(data) if data is not None and hasattr(mod, "ttl") else mod.TTL
        if time.time() - ts > (min(ttl, RETRY) if err else ttl):
            try:
                data, err = await mod.fetch(), None
            except Exception as e:
                err = str(e) or type(e).__name__
            cache[name] = (time.time(), data, err)
    if data is None:   # no stale data to fall back on
        raise HTTPException(502, err)
    if err:
        response.headers["X-Stale"] = "1"
    return data

class Static(StaticFiles):
    """Make browsers revalidate files, so a kiosk doesn't keep an old UI after an update."""
    async def get_response(self, path, scope):
        r = await super().get_response(path, scope)
        r.headers["Cache-Control"] = "no-cache"
        return r

app.mount("/", Static(directory="static", html=True))
