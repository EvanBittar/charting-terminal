"""Phase 1: import 1-minute candles, store in UTC, build higher timeframes."""
import csv, sqlite3
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

TF = {"1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400}

NY = ZoneInfo("America/New_York")

def in_session(symbol, ts):
    """Is the minute starting at ts inside market hours (New York time)?
    Metals: daily break 16:55-18:00, Sunday open 18:00. FX: Sunday open 17:00."""
    t = datetime.fromtimestamp(ts, NY)
    day, minute = t.weekday(), t.hour * 60 + t.minute   # Monday = 0
    metal = symbol.startswith(("XAU", "XAG"))
    close, open_ = (1015, 1080) if metal else (1020, 1020)
    if day == 5 or (day == 4 and minute >= close) or (day == 6 and minute < open_):
        return False
    return not (metal and close <= minute < open_)

BROKER = ZoneInfo("Europe/Athens")

def bucket(ts, step):
    """Candle start on broker time, so 4h and 1d open where MT5 opens them."""
    off = int(datetime.fromtimestamp(ts, BROKER).utcoffset().total_seconds())
    return (ts + off) // step * step - off

def connect(path="market.db"):
    db = sqlite3.connect(path, timeout=15)
    db.execute("PRAGMA journal_mode=WAL")  # live.py writes while the app reads
    db.execute("""CREATE TABLE IF NOT EXISTS candles(
        symbol TEXT, ts INTEGER, o REAL, h REAL, l REAL, c REAL, v INTEGER,
        PRIMARY KEY(symbol, ts))""")
    db.execute("CREATE TABLE IF NOT EXISTS drawings(symbol TEXT PRIMARY KEY, body TEXT)")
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
    previous, spacing = None, None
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
        ts = to_utc(when, tz)
        if previous is not None and ts > previous:
            spacing = min(spacing or ts - previous, ts - previous)
        previous = ts
        cur = db.execute("INSERT OR IGNORE INTO candles VALUES(?,?,?,?,?,?,?)",
                         (symbol, ts, o, h, l, c, v))
        added += cur.rowcount
        duplicates += 1 - cur.rowcount
    if spacing and spacing > 60 and added + duplicates > 10:
        db.rollback()
        raise ValueError("this is not an M1 file: export the M1 timeframe")
    db.commit()
    return {"added": added, "duplicates": duplicates, "invalid": invalid}

def gaps(db, symbol, min_minutes=5):
    """Holes with at least min_minutes missing INSIDE market hours."""
    out, prev = [], None
    for (ts,) in db.execute("SELECT ts FROM candles WHERE symbol=? ORDER BY ts", (symbol,)):
        if not in_session(symbol, ts):
            continue
        if prev and ts - prev > min_minutes * 60:
            missing = sum(in_session(symbol, t) for t in range(prev + 60, ts, 60))
            if missing >= min_minutes:
                out.append({"from": prev, "to": ts, "missing": missing})
        prev = ts
    return out

def next_cursor(db, symbol, tf, cursor):
    """End of the next candle that has market-hours data, or None at the end."""
    step = TF[tf]
    for (ts,) in db.execute("SELECT ts FROM candles WHERE symbol=? AND ts>=? ORDER BY ts", (symbol, cursor)):
        if in_session(symbol, ts):
            return bucket(ts, step) + step
    return None

def candles(db, symbol, tf, until=None, limit=1000, raw=False):
    """Candles built ONLY from minutes that closed by `until` (no future leak)."""
    step = TF[tf]
    cutoff = 2**62 if until is None else until - 60
    rows = db.execute("SELECT ts,o,h,l,c,v FROM candles WHERE symbol=? AND ts<=? ORDER BY ts DESC",
                      (symbol, cutoff))
    out = []
    for ts, o, h, l, c, v in rows:          # newest first
        if not raw and not in_session(symbol, ts):
            continue
        start = bucket(ts, step)
        if out and out[-1]["time"] == start:
            bar = out[-1]
            bar.update(open=o, high=max(bar["high"], h), low=min(bar["low"], l), volume=bar["volume"] + v)
        else:
            if len(out) == limit:
                break
            out.append(dict(time=start, open=o, high=h, low=l, close=c, volume=v))
    return out[::-1]