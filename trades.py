"""Paper trades. Placed values are never updated; outcomes are computed from 1m Bid candles."""
import data

COLS = "id symbol side entry sl tp spread placed ref note cancelled hindsight".split()

def connect(path="market.db"):
    db = data.connect(path)
    db.execute("""CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY, symbol TEXT, side TEXT,
        entry REAL, sl REAL, tp REAL, spread REAL, placed INTEGER, ref REAL, note TEXT,
        cancelled INTEGER, hindsight INTEGER)""")
    db.execute("CREATE TABLE IF NOT EXISTS seen(symbol TEXT PRIMARY KEY, ts INTEGER)")
    return db

def seen(db, symbol):
    row = db.execute("SELECT ts FROM seen WHERE symbol=?", (symbol,)).fetchone()
    return row[0] if row else 0

def reveal(db, symbol, until):
    with db:
        db.execute("INSERT INTO seen VALUES(?,?) ON CONFLICT(symbol) DO UPDATE SET ts=max(ts,excluded.ts)",
                   (symbol, until))

def place(db, symbol, side, entry, sl, tp, spread, cursor, note=""):
    last = data.candles(db, symbol, "1m", until=cursor, limit=1)
    if side not in ("buy", "sell") or not last or spread < 0:
        raise ValueError("invalid side, spread or cursor")
    ref = last[0]["close"]
    k = 1 if side == "buy" else -1
    price = entry if entry is not None else ref + (spread if k == 1 else 0)
    if not k * sl < k * price < k * tp:
        raise ValueError("stop and target must be on opposite sides of the entry")
    with db:
        db.execute("INSERT INTO trades VALUES(NULL,?,?,?,?,?,?,?,?,?,NULL,?)",
                   (symbol, side, entry, sl, tp, spread, cursor, ref, note, int(cursor < seen(db, symbol))))

def evaluate(t, bars):
    """bars: (ts,o,h,l,c) oldest first. A sell is a buy on negated prices."""
    k = 1 if t["side"] == "buy" else -1
    add_in, add_out = (t["spread"], 0) if k == 1 else (0, -t["spread"])
    sl, tp = k * t["sl"], k * t["tp"]
    entry = None if t["entry"] is None else k * t["entry"]
    is_limit = entry is not None and entry < k * t["ref"] + add_in
    fill = None
    for ts, o, h, l, _ in bars:
        if k == -1:
            o, h, l = -o, -l, -h
        just_filled = False
        if fill is None:
            if t["cancelled"] is not None and ts >= t["cancelled"]:
                break
            if entry is None:
                fill = o + add_in
            elif is_limit and l + add_in <= entry:
                fill = min(entry, o + add_in)
            elif not is_limit and h + add_in >= entry:
                fill = max(entry, o + add_in)
            else:
                continue
            just_filled = True
            if fill <= sl:  # gapped through the stop: no trade
                return {"status": "cancelled", "fill": None, "r": None}
        exit_price = None
        if l + add_out <= sl:  # stop first when one candle touches both
            exit_price = sl if just_filled else min(sl, o + add_out)
        elif h + add_out >= tp and not (just_filled and entry is not None):
            exit_price = tp
        if exit_price is not None:
            r = (exit_price - fill) / (fill - sl)
            return {"status": "win" if r > 0 else "loss", "fill": k * fill, "r": round(r, 2)}
    status = "open" if fill is not None else "cancelled" if t["cancelled"] is not None else "pending"
    return {"status": status, "fill": None if fill is None else k * fill, "r": None}

def listing(db, symbol):
    """Outcomes only up to the furthest point already revealed in replay."""
    out, mark = [], seen(db, symbol)
    for row in db.execute("SELECT * FROM trades WHERE symbol=? ORDER BY id", (symbol,)).fetchall():
        t = dict(zip(COLS, row))
        rows = db.execute("SELECT ts,o,h,l,c FROM candles WHERE symbol=? AND ts>=? AND ts<=? ORDER BY ts",
                          (symbol, t["placed"], mark - 60))
        out.append({**t, **evaluate(t, (r for r in rows if data.in_session(symbol, r[0])))})
    return out

def cancel(db, trade_id):
    row = db.execute("SELECT symbol FROM trades WHERE id=?", (trade_id,)).fetchone()
    if not row or not any(t["id"] == trade_id and t["status"] == "pending" for t in listing(db, row[0])):
        raise ValueError("only a pending order can be cancelled")
    with db:
        db.execute("UPDATE trades SET cancelled=? WHERE id=?", (seen(db, row[0]), trade_id))
