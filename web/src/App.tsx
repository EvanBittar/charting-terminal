import { dispose, init, registerOverlay, type Chart, type OverlayEvent } from "klinecharts";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
import "./overlays";
import Watchlist from "./Watchlist";
import Trades, { type Level } from "./Trades";

type Drawing = { name: string; points: { timestamp?: number; value?: number }[] };
const TFS = ["1m", "3m", "5m", "15m", "30m", "1h", "4h", "1d"];
const TOOLS = [["segment", "╱", "Trendline"], ["rayLine", "↗", "Ray"], ["horizontalStraightLine", "―", "Horizontal line"],
  ["verticalStraightLine", "│", "Vertical line"], ["priceChannelLine", "⫽", "Channel"], ["rect", "▭", "Rectangle"],
  ["levels", "≣", "Range levels (2 clicks: 1 then 0)"], ["position", "⇅", "Long/Short (entry, stop, target)"],
  ["midRect", "⊟", "Box with midline"], ["arrowPath", "↝", "Arrow path (4 clicks)"]];
const INDICATORS = ["MA", "EMA", "BOLL", "VOL", "RSI", "MACD"];
const ON_PRICE = ["MA", "EMA", "BOLL"];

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
  const [picking, setPicking] = useState(false);
  const [online, setOnline] = useState(false);
  const [indicators, setIndicators] = useState<string[]>([]);
  const [showTrades, setShowTrades] = useState(true);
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

  // The empty space after the last candle has no timestamps, so convert using the timeframe
  function anchor() {
    const bars = chart.current?.getDataList() ?? [];
    const step = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "4h": 14400, "1d": 86400 }[tf]! * 1000;
    return { last: bars.length - 1, time: bars.at(-1)?.timestamp ?? 0, step };
  }

  function draw(name: string, points?: Drawing["points"]) {
    const keep = ({ overlay }: OverlayEvent) => {
      saved.current.set(overlay.id, { name, points: overlay.points.map(({ timestamp, dataIndex, value }) => {
        const a = anchor();
        return { timestamp: timestamp ?? a.time + ((dataIndex ?? a.last) - a.last) * a.step, value };
      }) });
      persist();
      return false;
    };
    const id = chart.current?.createOverlay({
      name,
      points: points?.map((p) => {
        const a = anchor();
        return p.timestamp !== undefined && p.timestamp > a.time
          ? { dataIndex: a.last + Math.round((p.timestamp - a.time) / a.step), value: p.value } : p;
      }),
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
    c.setStyles({ grid: { horizontal: { color: "#1e1e22" }, vertical: { color: "#1e1e22" } },
      candle: { bar: { upColor: "#089981", downColor: "#f23645", upBorderColor: "#089981",
        downBorderColor: "#f23645", upWickColor: "#089981", downWickColor: "#f23645" } } });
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

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    INDICATORS.forEach((name) => {
      const pane = ON_PRICE.includes(name) ? "candle_pane" : `pane_${name}`;
      c.removeIndicator(pane, name);
      if (indicators.includes(name)) c.createIndicator(name, ON_PRICE.includes(name), { id: pane });
    });
  }, [indicators, ready]);

  useEffect(() => { chart.current?.resize(); }, [showTrades]);

  function removeDrawings() {
    if (!confirm("Delete all drawings on this symbol?")) return;
    saved.current.forEach((_, id) => chart.current?.removeOverlay(id));
    saved.current.clear();
    persist();
  }

  // Entry, stop and target of open and pending trades
  useEffect(() => {
    chart.current?.removeOverlay({ groupId: "trades" });
    levels.forEach(({ price, color, onMove }) => chart.current?.createOverlay({
      name: "horizontalStraightLine", groupId: "trades", lock: !onMove,
      onPressedMoveEnd: ({ overlay }) => { onMove?.(overlay.points[0].value!); return false; },
      onRightClick: () => true,
      points: [{ value: price }], styles: { line: { color, style: "dashed" as never } },
    }));
  }, [levels, ready]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (cursor === null || (e.target as HTMLElement).closest(e.code === "Space" ? "input, select, button" : "input, select")) return;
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

  // Live mode: refresh the forming candle every second (never during replay)
  useEffect(() => {
    setOnline(false);
    if (!symbol || cursor !== null) return;
    let busyNow = false;
    const id = setInterval(async () => {
      if (busyNow) return;
      busyNow = true;
      const target = chart.current;
      try {
        const [bars, last] = await Promise.all([
          get<Bar[]>(`/candles/${symbol}?tf=${tf}&limit=2`), get<number>(`/last/${symbol}`)]);
        // Skip until the history has loaded, or if the chart was replaced meanwhile
        if (target === chart.current && target?.getDataList().length) {
          bars.forEach((b) => target.updateData(toK(b)));
          setOnline(Date.now() / 1000 - last < 180);
        }
      } catch { setOnline(false); }
      busyNow = false;
    }, 1000);
    return () => clearInterval(id);
  }, [symbol, tf, cursor]);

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

  async function pick(e: React.MouseEvent<HTMLElement>) {
    if (!picking || !chart.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const [point] = chart.current.convertFromPixel([{ x: e.clientX - rect.left, y: e.clientY - rect.top }],
      { paneId: "candle_pane" }) as { timestamp?: number }[];
    if (!point?.timestamp) return setError("Click on a candle");
    // The clicked candle is the last one shown
    const next = await get<number | null>(`/next/${symbol}?tf=${tf}&cursor=${point.timestamp / 1000}`);
    if (next === null) return;
    setPicking(false);
    setPlaying(false);
    setError("");
    setCursor(next);
    setReload((n) => n + 1);
  }

  useEffect(() => {
    if (!picking) return;
    const cancel = (e: KeyboardEvent) => { if (e.key === "Escape") setPicking(false); };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [picking]);

  async function start() {
    if (!at) return setError("Choose a date first");
    setPicking(false);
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
    <div className="app">
      <header className="top">
        <select value={symbol} disabled={replaying} onChange={(e) => setSymbol(e.target.value)} style={{ fontWeight: 700 }}>
          {symbols.map((s) => <option key={s}>{s}</option>)}
        </select>
        <span className="sep" />
        {TFS.map((t) => <button key={t} className={t === tf ? "on" : ""} onClick={() => setTf(t)}>{t}</button>)}
        <span className="sep" />
        <select value="" onChange={(e) => {
          const n = e.target.value;
          setIndicators((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n]));
        }}>
          <option value="" disabled>ƒx Indicators</option>
          {INDICATORS.map((n) => <option key={n} value={n}>{indicators.includes(n) ? "✓ " : ""}{n}</option>)}
        </select>
        <span className="sep" />
        <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
        <button className={picking ? "on" : ""} onClick={() => setPicking(!picking)}>⏪ Replay</button>
        <button onClick={() => start().catch(fail)} title="Start from the date on the left">Go to date</button>
        {picking && <span className="on">Click a candle to start (Esc cancels)</span>}
        {replaying && <>
          <button onClick={back} title="Back (←)">⏮</button>
          <button onClick={() => setPlaying(!playing)} title="Play / pause (Space)">{playing ? "⏸" : "▶"}</button>
          <button onClick={forward} title="Step (→)">⏭</button>
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
            <option value={1000}>1×</option><option value={500}>2×</option><option value={100}>10×</option>
          </select>
          <button className="on" onClick={() => { setPlaying(false); setCursor(null); }}>✕ Exit replay</button>
        </>}
        <span className="sep" />
        <label style={{ cursor: "pointer", padding: "5px 8px" }}>⤒ Import CSV
          <input type="file" accept=".csv" hidden onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload(file).catch(fail);
            e.target.value = "";
          }} />
        </label>
        <button className={showTrades ? "on" : ""} onClick={() => setShowTrades(!showTrades)}>Trades</button>
        <a href="/api/backup" style={{ color: "inherit", textDecoration: "none", padding: "5px 8px" }}>💾 Backup</a>
        {!replaying && <span className={online ? "up" : "dim"}>{online ? "● Live" : "○ Offline"}</span>}
        <span className="dim">{notice}</span><span className="err">{error}</span>
      </header>
      <nav className="tools">
        {TOOLS.map(([n, icon, label]) => <button key={n} title={label} aria-label={label} onClick={() => draw(n)}>{icon}</button>)}
        <button title="Delete all drawings" aria-label="Delete all drawings" onClick={removeDrawings}>🗑</button>
      </nav>
      <main ref={box} className="chart" style={{ cursor: picking ? "crosshair" : undefined }}
        onClickCapture={(e) => { pick(e).catch(fail); }} />
      <Watchlist symbols={symbols} current={symbol} replaying={replaying} version={notice} onPick={setSymbol} />
      <footer className="bottom" style={{ display: showTrades ? "block" : "none" }}>
        {symbol && <Trades symbol={symbol} cursor={cursor} onLevels={setLevels}
          lastPrice={() => chart.current?.getDataList().at(-1)?.close} />}
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
