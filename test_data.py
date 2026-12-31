import data

HEAD = "<DATE>\t<TIME>\t<OPEN>\t<HIGH>\t<LOW>\t<CLOSE>\t<TICKVOL>"

def load(*rows, tz="UTC"):
    db = data.connect(":memory:")
    return db, data.import_csv(db, [HEAD, *rows], "X", tz)

def row(time, o, h, l, c, date="2024.01.02"):
    return f"{date}\t{time}\t{o}\t{h}\t{l}\t{c}\t10"

ROWS = [row("10:00:00", 1, 3, 1, 2), row("10:01:00", 2, 5, 2, 4), row("10:02:00", 4, 4, 0.5, 1)]

def test_aggregation():
    bar = data.candles(load(*ROWS)[0], "X", "5m")[0]
    assert (bar["open"], bar["high"], bar["low"], bar["close"], bar["volume"]) == (1, 5, 0.5, 1, 30)

def test_no_future_leak():
    db = load(*ROWS)[0]
    start = data.candles(db, "X", "1m")[0]["time"]
    bar = data.candles(db, "X", "1h", until=start + 120)[0]
    assert (bar["high"], bar["low"], bar["close"]) == (5, 1, 4)

def test_duplicates_and_invalid():
    report = load(ROWS[0], ROWS[0], row("10:05:00", 1, 0, 2, 1))[1]
    assert report == {"added": 1, "duplicates": 1, "invalid": 1}

def test_server_time_follows_dst():
    for date, utc_hour in (("2024.01.02", 8), ("2024.07.02", 7)):
        db = load(row("10:00:00", 1, 1, 1, 1, date), tz="ny7")[0]
        ts = data.candles(db, "X", "1m")[0]["time"]
        assert ts % 86400 == utc_hour * 3600

def test_broker_eu_follows_european_dst():
    # 28 Oct 2026: Europe has left summer time, the US has not
    for tz, utc_hour in (("broker_eu", 8), ("ny7", 7)):
        db = load(row("10:00:00", 1, 1, 1, 1, "2026.10.28"), tz=tz)[0]
        ts = data.candles(db, "X", "1m")[0]["time"]
        assert ts % 86400 == utc_hour * 3600

def test_session_filter():
    # UTC input, December (New York = UTC-5)
    db = load(row("21:54:00", 1, 2, 1, 2, "2026.12.17"),   # Thu 16:54, open
              row("22:30:00", 2, 9, 2, 9, "2026.12.17"),   # daily break
              row("12:00:00", 9, 9, 9, 9, "2026.12.19"))[0]  # Saturday
    db.execute("UPDATE candles SET symbol='XAUUSD'")
    assert [b["high"] for b in data.candles(db, "XAUUSD", "1m")] == [2]
    assert len(data.candles(db, "XAUUSD", "1m", raw=True)) == 3

def test_weekend_is_not_a_gap():
    db = load(row("21:54:00", 1, 1, 1, 1, "2026.12.18"),   # Friday close
              row("23:00:00", 1, 1, 1, 1, "2026.12.20"))[0]  # Sunday open
    db.execute("UPDATE candles SET symbol='XAUUSD'")
    assert data.gaps(db, "XAUUSD") == []

def test_replay_steps_without_leak():
    db = load(*ROWS, row("10:07:00", 7, 9, 7, 8))[0]
    start = data.candles(db, "X", "1m")[0]["time"]
    first = data.next_cursor(db, "X", "5m", start)
    assert first == start + 300
    assert data.candles(db, "X", "5m", until=first)[-1]["high"] == 5
    assert data.next_cursor(db, "X", "5m", first) == start + 600
    assert data.next_cursor(db, "X", "5m", start + 600) is None

def test_daily_candle_starts_at_broker_midnight():
    # 21:59 and 22:00 UTC in winter are two different broker days
    db = load(row("21:59:00", 1, 1, 1, 1), row("22:00:00", 2, 2, 2, 2))[0]
    bars = data.candles(db, "X", "1d")
    assert len(bars) == 2 and bars[1]["time"] % 86400 == 22 * 3600

def test_rejects_higher_timeframe_file():
    import pytest
    db = data.connect(":memory:")
    with pytest.raises(ValueError):
        data.import_csv(db, [HEAD, *(row(f"{h:02}:00:00", 1, 1, 1, 1) for h in range(12))], "X", "UTC")
    assert data.candles(db, "X", "1h") == []
