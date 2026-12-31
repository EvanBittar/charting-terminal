import io
import json
from datetime import datetime
from fastapi import FastAPI, HTTPException, UploadFile
import data

app = FastAPI(title="Charting Terminal")

@app.post("/import/{symbol}")
def upload(symbol: str, file: UploadFile, tz: str = "broker_eu"):
    raw = file.file.read()
    text = raw.decode("utf-16" if raw[:2] in (b"\xff\xfe", b"\xfe\xff") else "utf-8-sig")
    try:
        return data.import_csv(data.connect(), io.StringIO(text), symbol.upper(), tz)
    except (ValueError, KeyError, StopIteration) as e:
        raise HTTPException(400, str(e) or "empty file")

@app.get("/candles/{symbol}")
def get_candles(symbol: str, tf: str = "15m", until: int | None = None, limit: int = 1000,
                raw: bool = False):
    if tf not in data.TF:
        raise HTTPException(400, f"tf must be one of {list(data.TF)}")
    return data.candles(data.connect(), symbol.upper(), tf, until, limit, raw)

@app.get("/gaps/{symbol}")
def get_gaps(symbol: str):
    return data.gaps(data.connect(), symbol.upper())

@app.get("/symbols")
def symbols():
    return [r[0] for r in data.connect().execute("SELECT DISTINCT symbol FROM candles ORDER BY 1")]

@app.get("/drawings/{symbol}")
def load_drawings(symbol: str):
    row = data.connect().execute("SELECT body FROM drawings WHERE symbol=?", (symbol,)).fetchone()
    return json.loads(row[0]) if row else []

@app.put("/drawings/{symbol}")
def save_drawings(symbol: str, items: list[dict]):
    with data.connect() as db:
        db.execute("INSERT OR REPLACE INTO drawings VALUES(?,?)", (symbol, json.dumps(items)))
    return {"saved": len(items)}

@app.get("/cursor")
def cursor_at(at: datetime):
    """Broker wall-clock time (as shown on the chart) to a UTC cursor."""
    return data.to_utc(at.replace(tzinfo=None), "broker_eu")

@app.get("/next/{symbol}")
def next_step(symbol: str, tf: str, cursor: int):
    return data.next_cursor(data.connect(), symbol, tf, cursor)
