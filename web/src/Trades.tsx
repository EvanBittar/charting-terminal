import { useEffect, useState } from "react";

type Trade = { id: number; side: string; entry: number | null; sl: number; tp: number; placed: number;
  status: string; fill: number | null; r: number | null; hindsight: number; note: string };
const when = (ts: number) => new Date(ts * 1000).toLocaleString("en-GB", { timeZone: "Europe/Athens" });
const spreadFor = (s: string) => (s.startsWith("XAU") ? "0.30" : s.endsWith("JPY") ? "0.02" : "0.0001");

type Summary = { trades: number; win_rate: number | null; expectancy: number | null; total_r: number;
  profit_factor: number | null; max_drawdown: number; losing_streak: number };
type Stats = { all: Summary; excluded: number; setups: Record<string, Summary>; curve: number[] };
const COLUMNS: [keyof Summary, string][] = [["trades", "Trades"], ["win_rate", "Win %"], ["expectancy", "Expectancy (R)"],
  ["total_r", "Total R"], ["profit_factor", "Profit factor"], ["max_drawdown", "Max DD (R)"], ["losing_streak", "Losing streak"]];

function Report({ stats }: { stats: Stats }) {
  const lo = Math.min(...stats.curve), span = Math.max(...stats.curve) - lo || 1;
  const points = stats.curve.map((v, i) => `${(i / Math.max(stats.curve.length - 1, 1)) * 300},${58 - ((v - lo) / span) * 56}`);
  return (
    <div style={{ margin: "8px 0" }}>
      <table style={{ width: "100%", textAlign: "left" }}>
        <thead><tr><th>Setup</th>{COLUMNS.map(([, label]) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>
          {[["All", stats.all] as const, ...Object.entries(stats.setups)].map(([name, s], i) => (
            <tr key={i}><td>{name}</td>{COLUMNS.map(([k]) => <td key={k}>{s[k] ?? "–"}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <svg width="300" height="60" aria-label="Cumulative R">
        <polyline points={points.join(" ")} fill="none" stroke="#508cff" strokeWidth="2" />
      </svg>
      <div style={{ color: "#999" }}>Excluded hindsight trades: {stats.excluded}
        {stats.all.trades < 30 && " · Small sample: do not draw conclusions yet"}</div>
    </div>
  );
}

export type Level = { price: number; color: string };

export default function Trades({ symbol, cursor, onLevels }:
  { symbol: string; cursor: number | null; onLevels: (l: Level[]) => void }) {
  const [list, setList] = useState<Trade[]>([]);
  const [form, setForm] = useState({ side: "buy", entry: "", sl: "", tp: "", spread: "", note: "" });
  const [error, setError] = useState("");
  const [stats, setStats] = useState<Stats | null>(null);

  const get = async (url: string) => {
    const res = await fetch("/api" + url);
    if (!res.ok) throw new Error(`request failed (${res.status})`);
    return res.json();
  };
  const load = () => Promise.all([get(`/trades/${symbol}`), get(`/stats/${symbol}`)])
    .then(([t, s]) => {
      setList(t); setStats(s);
      onLevels((t as Trade[]).filter((x) => x.status === "open" || x.status === "pending").flatMap((x) => {
        const price = x.fill ?? x.entry;
        return [...(price === null ? [] : [{ price, color: "#508cff" }]),
                { price: x.sl, color: "#f23645" }, { price: x.tp, color: "#2dc08e" }];
      }));
    }).catch((e) => setError(e.message));
  useEffect(() => { if (symbol) load(); }, [symbol, cursor]);

  async function send(url: string, body?: object) {
    const res = await fetch("/api" + url, { method: "POST", headers: { "Content-Type": "application/json" },
      body: body && JSON.stringify(body) });
    setError(res.ok ? "" : (await res.json().catch(() => ({}))).detail?.toString() ?? "request failed");
    await load();
    return res.ok;
  }

  async function lock() {
    if (!form.sl || !form.tp) return setError("Stop and target are required");
    if (!confirm("Lock this trade? It cannot be edited or deleted.")) return;
    const ok = await send(`/trades/${symbol}`, { side: form.side, cursor, note: form.note,
      entry: form.entry ? Number(form.entry) : null, sl: Number(form.sl), tp: Number(form.tp),
      spread: Number(form.spread || spreadFor(symbol)) });
    if (ok) setForm({ ...form, entry: "", sl: "", tp: "", note: "" });
  }

  const input = (key: "entry" | "sl" | "tp" | "spread" | "note", hint: string, width = 90) => (
    <input placeholder={hint} value={form[key]} style={{ width }}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
  );

  return (
    <div style={{ height: "28vh", overflow: "auto", padding: 8, fontSize: 13 }}>
      {cursor !== null ? (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <select value={form.side} onChange={(e) => setForm({ ...form, side: e.target.value })}>
            <option value="buy">Buy</option><option value="sell">Sell</option>
          </select>
          {input("entry", "Entry (empty = market)", 160)}{input("sl", "Stop")}{input("tp", "Target")}
          {input("spread", `Spread ${spreadFor(symbol)}`)}{input("note", "Setup / note", 200)}
          <button onClick={lock}>Lock trade</button>
        </div>
      ) : <div>Start a replay to place a trade.</div>}
      <span style={{ color: "#f77" }}>{error}</span>
      <a href={`/api/export/${symbol}`} style={{ color: "#8bf", float: "right" }}>Export CSV</a>
      {stats && <Report stats={stats} />}
      <table style={{ width: "100%", textAlign: "left" }}>
        <thead><tr>{["Placed", "Side", "Entry", "Stop", "Target", "Status", "R", "Note", ""].map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {[...list].reverse().map((t) => (
            <tr key={t.id}>
              <td>{when(t.placed)}{t.hindsight ? " ⚠ hindsight" : ""}</td><td>{t.side}</td>
              <td>{t.fill?.toFixed(5).replace(/0+$/, "") ?? t.entry ?? "market"}</td><td>{t.sl}</td><td>{t.tp}</td>
              <td>{t.status}</td><td>{t.r}</td><td>{t.note}</td>
              <td>{t.status === "pending" && <button onClick={() => send(`/cancel/${t.id}`)}>Cancel</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
