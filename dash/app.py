import importlib, pkgutil, time
from fastapi import FastAPI, HTTPException
from fastapi.staticfiles import StaticFiles
import widgets

REG = {m.name: importlib.import_module(f"widgets.{m.name}")
       for m in pkgutil.iter_modules(widgets.__path__)}
cache = {}  # name -> (timestamp, data)

app = FastAPI()

@app.get("/api")
def names():
    return sorted(REG)

@app.get("/api/{name}")
async def get(name: str):
    mod = REG.get(name)
    if not mod:
        raise HTTPException(404)
    ts, data = cache.get(name, (0, None))
    if time.time() - ts > mod.TTL:
        try:
            data = await mod.fetch()
            cache[name] = (time.time(), data)
        except Exception as e:
            if data is None:   # no stale data to fall back on
                raise HTTPException(502, str(e))
    return data

app.mount("/", StaticFiles(directory="static", html=True))
