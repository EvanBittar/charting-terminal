import data, live

class FakeMT5:
    TIMEFRAME_M1 = 1
    def __init__(self, close):
        self.close = close
    def copy_rates_from_pos(self, *_):
        # 2026-12-09 10:00 broker time
        return [dict(time=1796810400, open=1, high=3, low=1, close=self.close, tick_volume=5)]

def test_forming_bar_is_updated_and_stored_in_utc():
    db = data.connect(":memory:")
    live.sync(FakeMT5(2), db, "XAUUSD", 1)
    ts = live.sync(FakeMT5(3), db, "XAUUSD", 1)
    assert ts == 1796810400 - 7200
    assert db.execute("SELECT c FROM candles").fetchall() == [(3.0,)]
