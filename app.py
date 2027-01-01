import csv
import io
import json
import os
import sqlite3
import tempfile
from datetime import datetime
from fastapi import FastAPI, HTTPException, UploadFile
import data
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
import trades
from fastapi import Response
from pydantic import BaseModel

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
    db = trades.connect()
    if until is not None:
        trades.reveal(db, symbol.upper(), until)
    return data.candles(db, symbol.upper(), tf, until, limit, raw)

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

class Order(BaseModel):
    side: str
    entry: float | None = None
    sl: float
    tp: float
    spread: float
    cursor: int
    note: str = ""

def checked(action):
    try:
        return action()
    except ValueError as e:
        raise HTTPException(400, str(e))

@app.post("/trades/{symbol}")
def place_trade(symbol: str, o: Order):
    return checked(lambda: trades.place(trades.connect(), symbol, **o.model_dump()))

@app.get("/trades/{symbol}")
def list_trades(symbol: str):
    return trades.listing(trades.connect(), symbol)

@app.post("/cancel/{trade_id}")
def cancel_trade(trade_id: int):
    return checked(lambda: trades.cancel(trades.connect(), trade_id))

@app.get("/export/{symbol}")
def export(symbol: str):
    out = io.StringIO()
    w = csv.DictWriter(out, trades.COLS + ["status", "fill", "r", "closed"])
    w.writeheader()
    for t in trades.listing(trades.connect(), symbol):
        for key in ("placed", "cancelled", "closed"):
            if t.get(key) is not None:
                t[key] = datetime.fromtimestamp(t[key], data.ZoneInfo("Europe/Athens")).strftime("%Y-%m-%d %H:%M")
        w.writerow(t)
    return Response("\ufeff" + out.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f"attachment; filename={symbol}_trades.csv"})

@app.get("/stats/{symbol}")
def get_stats(symbol: str):
    return trades.stats(trades.listing(trades.connect(), symbol))

@app.get("/backup")
def backup():
    """A consistent copy of market.db (candles, drawings, trades)."""
    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    src, dst = trades.connect(), sqlite3.connect(path)
    src.backup(dst)
    dst.close()
    src.close()
    name = f"market-backup-{datetime.now():%Y%m%d-%H%M}.db"
    return FileResponse(path, filename=name, background=BackgroundTask(os.remove, path))

@app.get("/last/{symbol}")
def last_time(symbol: str):
    return data.connect().execute("SELECT max(ts) FROM candles WHERE symbol=?", (symbol,)).fetchone()[0]
