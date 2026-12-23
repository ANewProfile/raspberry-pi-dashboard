import httpx
TTL = 600

async def fetch():
    async with httpx.AsyncClient(timeout=10) as c:
        r = await c.get("https://api.open-meteo.com/v1/forecast", params={
            "latitude": 42.36, "longitude": -71.06,
            "current": "temperature_2m",
            "daily": "temperature_2m_max,temperature_2m_min",
            "temperature_unit": "fahrenheit",
            "timezone": "America/New_York"})
        r.raise_for_status()
        j = r.json()
    return {"temp": j["current"]["temperature_2m"],
            "hi": j["daily"]["temperature_2m_max"][0],
            "lo": j["daily"]["temperature_2m_min"][0]}
