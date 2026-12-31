"""Phase 1: import 1-minute candles, store in UTC, build higher timeframes."""
import csv, sqlite3
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

TF = {"1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}

def connect(path="market.db"):
    db = sqlite3.connect(path)
    db.execute("""CREATE TABLE IF NOT EXISTS candles(
        symbol TEXT, ts INTEGER, o REAL, h REAL, l REAL, c REAL, v INTEGER,
        PRIMARY KEY(symbol, ts))""")
    return db

def to_utc(local, tz):
    # "ny7": common MT5 server time (New York + 7 hours, follows US DST)
    # "broker_eu": UTC+2 winter / UTC+3 summer, European DST dates
    if tz == "broker_eu":
        tz = "Europe/Athens"
    if tz == "ny7":
        local, tz = local - timedelta(hours=7), "America/New_York"
    zone = timezone.utc if tz == "UTC" else ZoneInfo(tz)
    return int(local.replace(tzinfo=zone).timestamp())

def import_csv(db, lines, symbol, tz):
    """MT5 'Export bars' format (M1). Returns a data-quality report."""
    reader = csv.reader(lines, delimiter="\t")
    head = [x.strip("<>").upper() for x in next(reader)]
    col = {name: i for i, name in enumerate(head)}
    missing = {"DATE", "TIME", "OPEN", "HIGH", "LOW", "CLOSE"} - col.keys()
    if missing:
        raise ValueError(f"missing columns: {sorted(missing)}")
    added = duplicates = invalid = 0
    for row in reader:
        try:
            when = datetime.strptime(f"{row[col['DATE']]} {row[col['TIME']]}", "%Y.%m.%d %H:%M:%S")
            o, h, l, c = (float(row[col[k]]) for k in ("OPEN", "HIGH", "LOW", "CLOSE"))
            v = int(row[col["TICKVOL"]]) if "TICKVOL" in col else 0
            if not (l <= min(o, c) <= max(o, c) <= h):
                raise ValueError("bad OHLC")
        except (ValueError, IndexError):
            invalid += 1
            continue
        cur = db.execute("INSERT OR IGNORE INTO candles VALUES(?,?,?,?,?,?,?)",
                         (symbol, to_utc(when, tz), o, h, l, c, v))
        added += cur.rowcount
        duplicates += 1 - cur.rowcount
    db.commit()
    return {"added": added, "duplicates": duplicates, "invalid": invalid}

def gaps(db, symbol, min_minutes=5):
    """Holes of at least min_minutes, skipping the normal weekend close."""
    out, prev = [], None
    for (ts,) in db.execute("SELECT ts FROM candles WHERE symbol=? ORDER BY ts", (symbol,)):
        if prev and ts - prev > min_minutes * 60:
            friday = datetime.fromtimestamp(prev, timezone.utc).weekday() == 4
            if not (friday and ts - prev < 60 * 3600):
                out.append({"from": prev, "to": ts, "missing": (ts - prev) // 60 - 1})
        prev = ts
    return out

def candles(db, symbol, tf, until=None, limit=1000):
    """Candles built ONLY from minutes that closed by `until` (no future leak)."""
    step = TF[tf]
    cutoff = 2**62 if until is None else until - 60
    rows = db.execute("SELECT ts,o,h,l,c,v FROM candles WHERE symbol=? AND ts<=? ORDER BY ts DESC",
                      (symbol, cutoff))
    out = []
    for ts, o, h, l, c, v in rows:          # newest first
        start = ts - ts % step
        if out and out[-1]["time"] == start:
            bar = out[-1]
            bar.update(open=o, high=max(bar["high"], h), low=min(bar["low"], l), volume=bar["volume"] + v)
        else:
            if len(out) == limit:
                break
            out.append(dict(time=start, open=o, high=h, low=l, close=c, volume=v))
    return out[::-1]
