import { useEffect, useState } from "react";

type Trade = { id: number; side: string; entry: number | null; sl: number; tp: number; placed: number;
  status: string; fill: number | null; r: number | null; hindsight: number; note: string };
const when = (ts: number) => new Date(ts * 1000).toLocaleString("en-GB", { timeZone: "Europe/Athens" });
const spreadFor = (s: string) => (s.startsWith("XAU") ? "0.30" : s.endsWith("JPY") ? "0.02" : "0.0001");

export default function Trades({ symbol, cursor }: { symbol: string; cursor: number | null }) {
  const [list, setList] = useState<Trade[]>([]);
  const [form, setForm] = useState({ side: "buy", entry: "", sl: "", tp: "", spread: "", note: "" });
  const [error, setError] = useState("");

  const load = () => fetch(`/api/trades/${symbol}`).then((r) => r.json()).then(setList).catch((e) => setError(e.message));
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
