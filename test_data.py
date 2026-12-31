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
