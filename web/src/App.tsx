import { dispose, init, registerOverlay, type Chart, type OverlayEvent } from "klinecharts";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import Trades, { type Level } from "./Trades";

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

type Bar = { time: number; open: number; high: number; low: number; close: number; volume: number };
const toK = ({ time, ...b }: Bar) => ({ ...b, timestamp: time * 1000 });
const session = JSON.parse(localStorage.getItem("replay") ?? "null") as
  { symbol: string; tf: string; cursor: number } | null;

function App() {
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const saved = useRef(new Map<string, Drawing>());
  const [symbols, setSymbols] = useState<string[]>([]);
  const [symbol, setSymbol] = useState("");
  const [tf, setTf] = useState(session?.tf ?? "15m");
  const [cursor, setCursor] = useState<number | null>(session?.cursor ?? null);
  const [at, setAt] = useState("");
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(500);
  const [reload, setReload] = useState(0);
  const busy = useRef(false);
  const [levels, setLevels] = useState<Level[]>([]);
  const [ready, setReady] = useState(0);
  const [notice, setNotice] = useState("");
  const replaying = cursor !== null;
  // Separate drawings in replay: live drawings were made knowing the future
  const key = replaying ? `${symbol}_replay` : symbol;
  const [error, setError] = useState("");
  const fail = (e: Error) => setError(e.message);

  useEffect(() => {
    get<string[]>("/symbols").then((s) => { setSymbols(s); setSymbol(session?.symbol ?? s[0] ?? ""); }).catch(fail);
  }, []);

  const persist = () =>
    fetch(`/api/drawings/${key}`, { method: "PUT", headers: { "Content-Type": "application/json" },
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
    const until = cursor === null ? "" : `&until=${cursor}`;
    Promise.all([get<Bar[]>(`/candles/${symbol}?tf=${tf}&limit=5000${until}`), get<Drawing[]>(`/drawings/${key}`)])
      .then(([bars, drawings]) => {
        if (stale) return;
        setError("");
        c.applyNewData(bars.map(toK));
        drawings.forEach((d) => draw(d.name, d.points));
        setReady((n) => n + 1);
        if (!bars.length) setError("No candles before this time");
      })
      .catch(fail);
    const resize = () => c.resize();
    window.addEventListener("resize", resize);
    return () => { stale = true; window.removeEventListener("resize", resize); dispose(c); };
  }, [symbol, tf, replaying, reload]);

  useEffect(() => {
    if (!symbol) return;
    if (cursor === null) localStorage.removeItem("replay");
    else localStorage.setItem("replay", JSON.stringify({ symbol, tf, cursor }));
  }, [symbol, tf, cursor]);

  // Entry, stop and target of open and pending trades
  useEffect(() => {
    chart.current?.removeOverlay({ groupId: "trades" });
    levels.forEach(({ price, color }) => chart.current?.createOverlay({
      name: "horizontalStraightLine", groupId: "trades", lock: true,
      points: [{ value: price }], styles: { line: { color, style: "dashed" as never } },
    }));
  }, [levels, ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (cursor === null || (e.target as HTMLElement).closest("input, select, button")) return;
      if (e.code === "ArrowRight") forward();
      else if (e.code === "ArrowLeft") back();
      else if (e.code === "Space") setPlaying((p) => !p);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  async function upload(file: File) {
    const name = prompt("Symbol name", file.name.split("_")[0].toUpperCase());
    if (!name) return;
    const body = new FormData();
    body.append("file", file);
    setNotice("Importing…");
    const res = await fetch(`/api/import/${name}`, { method: "POST", body });
    const out = await res.json();
    if (!res.ok) { setNotice(""); return setError(String(out.detail)); }
    setError("");
    setNotice(`Added ${out.added}, duplicates ${out.duplicates}, invalid ${out.invalid}`);
    setSymbols(await get<string[]>("/symbols"));
    if (cursor === null) { setSymbol(name.toUpperCase()); setReload((n) => n + 1); }
  }

  async function forward() {
    if (cursor === null || busy.current) return;
    busy.current = true;
    const target = chart.current;
    try {
      const next = await get<number | null>(`/next/${symbol}?tf=${tf}&cursor=${cursor}`);
      if (next === null) return setPlaying(false);
      const bars = await get<Bar[]>(`/candles/${symbol}?tf=${tf}&limit=2&until=${next}`);
      if (target !== chart.current) return;  // symbol or timeframe changed meanwhile
      bars.forEach((b) => target?.updateData(toK(b)));
      setCursor(next);
    } catch (e) {
      setPlaying(false);
      fail(e as Error);
    } finally {
      busy.current = false;
    }
  }

  function back() {
    const last = chart.current?.getDataList().at(-1);
    if (cursor === null || !last) return;
    setPlaying(false);
    setCursor(last.timestamp / 1000);
    setReload((n) => n + 1);
  }

  async function start() {
    if (!at) return setError("Choose a date first");
    setPlaying(false);
    setCursor(await get<number>(`/cursor?at=${at}`));
    setReload((n) => n + 1);
  }

  useEffect(() => {
    if (!playing) return;
    const id = setTimeout(forward, speed);
    return () => clearTimeout(id);
  }, [playing, cursor, speed, tf]);

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", gap: 8, padding: 8, flexWrap: "wrap" }}>
        <select value={symbol} disabled={replaying} onChange={(e) => setSymbol(e.target.value)}>
          {symbols.map((s) => <option key={s}>{s}</option>)}
        </select>
        {TFS.map((t) => <button key={t} disabled={t === tf} onClick={() => setTf(t)}>{t}</button>)}
        <span style={{ width: 16 }} />
        {TOOLS.map(([n, label]) => <button key={n} onClick={() => draw(n)}>{label}</button>)}
        <span style={{ width: 16 }} />
        <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        <button onClick={() => start().catch(fail)}>Replay from</button>
        {replaying && <>
          <button onClick={back}>◀ Back</button>
          <button onClick={() => setPlaying(!playing)}>{playing ? "Pause" : "Play"}</button>
          <button onClick={forward}>Step ▶</button>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value={1000}>1×</option><option value={500}>2×</option><option value={100}>10×</option>
          </select>
          <button onClick={() => { setPlaying(false); setCursor(null); }}>Exit replay</button>
        </>}
        <label>Import CSV <input type="file" accept=".csv" onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload(file).catch(fail);
          e.target.value = "";
        }} style={{ width: 100 }} /></label>
        <span>{notice}</span>
        <span style={{ color: "#f77" }}>{error}</span>
      </div>
      <div ref={box} style={{ flex: 1, minHeight: 0 }} />
      {symbol && <Trades symbol={symbol} cursor={cursor} onLevels={setLevels} />}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
