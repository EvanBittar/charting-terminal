"""Copies M1 candles from the running MetaTrader 5 terminal into market.db.
Read-only: it never sends orders and needs no password (the terminal is already logged in)."""
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # some Python setups do not add the script folder
os.chdir(HERE)                 # use the same market.db as the server

import data

SYMBOLS = os.environ.get("LIVE_SYMBOLS", "XAUUSD,EURUSD,GBPJPY").split(",")

def sync(mt5, db, symbol, count):
    """Upsert the newest `count` bars (the forming one changes). Returns the newest UTC time or None."""
    rates = mt5.copy_rates_from_pos(symbol, mt5.TIMEFRAME_M1, 0, count)
    if rates is None or not len(rates):
        return None
    rows = []
    for r in rates:
        # MT5 bar times are broker wall-clock time written as if it were UTC
        local = datetime.fromtimestamp(int(r["time"]), timezone.utc).replace(tzinfo=None)
        rows.append((symbol.upper(), data.to_utc(local, "broker_eu"), float(r["open"]), float(r["high"]),
                     float(r["low"]), float(r["close"]), int(r["tick_volume"])))
    with db:
        db.executemany("INSERT OR REPLACE INTO candles VALUES(?,?,?,?,?,?,?)", rows)
    return rows[-1][1]

def main():
    import MetaTrader5 as mt5
    if not mt5.initialize():
        raise SystemExit(f"Open MetaTrader 5 first: {mt5.last_error()}")
    db = data.connect()
    symbols = [s.strip() for s in SYMBOLS if mt5.symbol_select(s.strip(), True)]
    print("Live symbols:", symbols or "none found, check the names in Market Watch")
    for s in symbols:
        newest = sync(mt5, db, s, 50000)
        if newest and newest > time.time() + 120:
            print(f"WARNING: {s} bars are in the future, the broker timezone is not broker_eu")
    tick = 0
    try:
        while symbols:
            tick += 1
            for s in symbols:
                sync(mt5, db, s, 1500 if tick % 60 == 0 else 3)  # every minute, repair short outages
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        mt5.shutdown()

if __name__ == "__main__":
    main()