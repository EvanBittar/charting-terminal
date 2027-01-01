import { useEffect, useState } from "react";

type Quote = { last: number; change: number };

// Prices are hidden during replay so other symbols cannot reveal the future
export default function Watchlist({ symbols, current, replaying, version, onPick }:
  { symbols: string[]; current: string; replaying: boolean; version: string; onPick: (s: string) => void }) {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});

  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (replaying) return;
    symbols.forEach(async (s) => {
      const res = await fetch(`/api/candles/${s}?tf=1d&limit=2`);
      if (!res.ok) return;
      const bars: { close: number }[] = await res.json();
      if (bars.length < 2) return;
      const [prev, now] = bars;
      setQuotes((q) => ({ ...q, [s]: { last: now.close, change: (now.close / prev.close - 1) * 100 } }));
    });
  }, [symbols, replaying, version, tick]);

  return (
    <aside className="watch">
      <div className="row dim"><span>Symbol</span><span>Last</span><span>Chg%</span></div>
      {symbols.map((s) => {
        const q = replaying ? undefined : quotes[s];
        return (
          <div key={s} className={s === current ? "row on" : "row"} onClick={() => !replaying && onPick(s)}>
            <b>{s}</b><span>{q?.last.toFixed(s.startsWith("XAU") ? 2 : s.endsWith("JPY") ? 3 : 5) ?? "–"}</span>
            <span className={q && q.change < 0 ? "down" : "up"}>{q ? `${q.change.toFixed(2)}%` : "–"}</span>
          </div>
        );
      })}
    </aside>
  );
}
