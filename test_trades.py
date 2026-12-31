import trades

def run(side, entry, sl, tp, *bars, spread=0.0, ref=100.0):
    t = dict(side=side, entry=entry, sl=sl, tp=tp, spread=spread, ref=ref, cancelled=None)
    return trades.evaluate(t, [(i * 60, *b, b[-1]) for i, b in enumerate(bars)])

def test_both_touched_is_a_loss():
    assert run("buy", None, 99, 102, (100, 103, 98))["r"] == -1

def test_buy_pays_spread_on_entry():
    out = run("buy", None, 99, 102, (100, 102, 100), spread=0.5)
    assert (out["status"], out["fill"], out["r"]) == ("win", 100.5, 1.0)

def test_sell_pays_spread_on_exit():
    assert run("sell", None, 101, 98, (100, 100.6, 99), spread=0.5)["status"] == "loss"
    assert run("sell", None, 101, 98, (100, 100, 98), spread=0.5)["status"] == "open"

def test_limit_does_not_win_on_fill_candle():
    assert run("buy", 99, 98, 101, (100, 102, 99))["status"] == "open"
    assert run("buy", 99, 98, 101, (100, 102, 99), (100, 101, 100))["r"] == 2
    assert run("buy", 99, 98, 101, (100, 100, 99.5))["status"] == "pending"

def test_gap_through_stop_slips():
    assert run("buy", None, 99, 110, (100, 100, 100), (97, 98, 96))["r"] == -3

def test_trade_after_looking_ahead_is_flagged():
    db = trades.connect(":memory:")
    db.execute("INSERT INTO candles VALUES('XAUUSD',1798534800,100,100,100,100,1)")
    trades.reveal(db, "XAUUSD", 1798538400)
    trades.place(db, "XAUUSD", "buy", None, 99, 102, 0, 1798534860)
    assert trades.listing(db, "XAUUSD")[0]["hindsight"] == 1

def test_statistics_by_hand():
    s = trades.summary([2, -1, -1, 2, -1])
    assert (s["win_rate"], s["expectancy"], s["total_r"]) == (40.0, 0.2, 1)
    assert (s["profit_factor"], s["max_drawdown"], s["losing_streak"]) == (1.33, 2, 2)

def test_hindsight_is_excluded():
    base = dict(id=1, note="fvg", closed=60)
    out = trades.stats([{**base, "r": 2, "hindsight": 0}, {**base, "r": 5, "hindsight": 1}])
    assert (out["all"]["total_r"], out["excluded"], out["curve"]) == (2, 1, [0, 2])
