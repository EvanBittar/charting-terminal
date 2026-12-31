import io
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
