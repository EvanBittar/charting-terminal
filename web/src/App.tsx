import { dispose, init, registerOverlay, type Chart, type OverlayEvent } from "klinecharts";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

type Drawing = { name: string; points: { timestamp?: number; value?: number }[] };
const TFS = ["1m", "5m", "15m", "1h", "4h", "1d"];
const TOOLS = [["horizontalStraightLine", "Horizontal"], ["segment", "Trendline"], ["rect", "Rectangle"]];

// KLineCharts has no built-in rectangle: two clicks give opposite corners
registerOverlay({
  name: "rect",
  totalStep: 3,
  needDefaultPointFigure: true,
  createPointFigures: ({ coordinates: [a, b] }) =>
    b ? [{ type: "rect", attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y),
           width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) },
           styles: { style: "stroke_fill", color: "rgba(80,140,255,0.15)", borderColor: "#508cff" } }] : [],
});

async function get<T>(url: string): Promise<T> {
  const res = await fetch("/api" + url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

function App() {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const saved = useRef(new Map<string, Drawing>());
  const [symbols, setSymbols] = useState<string[]>([]);
  const [symbol, setSymbol] = useState("");
  const [tf, setTf] = useState("15m");
  const [error, setError] = useState("");
  const fail = (e: Error) => setError(e.message);

  useEffect(() => {
    get<string[]>("/symbols").then((s) => { setSymbols(s); setSymbol(s[0] ?? ""); }).catch(fail);
  }, []);

  const persist = () =>
    fetch(`/api/drawings/${symbol}`, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify([...saved.current.values()]) })
      .then((r) => { if (!r.ok) throw new Error("drawings not saved"); }).catch(fail);

  function draw(name: string, points?: Drawing["points"]) {
    const keep = ({ overlay }: OverlayEvent) => {
      saved.current.set(overlay.id, { name, points: overlay.points.map(({ timestamp, value }) => ({ timestamp, value })) });
      persist();
      return false;
    };
    const id = chart.current?.createOverlay({
      name, points,
      onDrawEnd: keep,
      onPressedMoveEnd: keep,
      onRightClick: ({ overlay }) => {
        chart.current?.removeOverlay(overlay.id);
        saved.current.delete(overlay.id);
        persist();
        return true;
      },
    });
    if (points && typeof id === "string") saved.current.set(id, { name, points });
  }

  useEffect(() => {
    if (!symbol || !box.current) return;
    let stale = false;
    const c = init(box.current, { timezone: "Europe/Athens", styles: "dark" })!;
    chart.current = c;
    saved.current = new Map();
    c.setPriceVolumePrecision(symbol.startsWith("XAU") ? 2 : symbol.endsWith("JPY") ? 3 : 5, 0);
    type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };
    Promise.all([get<Bar[]>(`/candles/${symbol}?tf=${tf}&limit=5000`), get<Drawing[]>(`/drawings/${symbol}`)])
      .then(([bars, drawings]) => {
        if (stale) return;
        setError("");
        c.applyNewData(bars.map(({ time, ...b }) => ({ ...b, timestamp: time * 1000 })));
        drawings.forEach((d) => draw(d.name, d.points));
      })
      .catch(fail);
    const resize = () => c.resize();
    window.addEventListener("resize", resize);
    return () => { stale = true; window.removeEventListener("resize", resize); dispose(c); };
  }, [symbol, tf]);

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 8, padding: 8 }}>
        <select value={symbol} onChange={(e) => setSymbol(e.target.value)}>
          {symbols.map((s) => <option key={s}>{s}</option>)}
        </select>
        {TFS.map((t) => <button key={t} disabled={t === tf} onClick={() => setTf(t)}>{t}</button>)}
        <span style={{ width: 16 }} />
        {TOOLS.map(([n, label]) => <button key={n} onClick={() => draw(n)}>{label}</button>)}
        <span style={{ color: "#f77" }}>{error}</span>
      </div>
      <div ref={box} style={{ flex: 1, minHeight: 0 }} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
