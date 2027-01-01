import { useState } from "react";
import { lotSize } from "./lot";

const stored = (k: string, d: string) => localStorage.getItem(k) ?? d;

export default function Risk({ symbol, entry, stop }: { symbol: string; entry?: number; stop: number }) {
  const [balance, setBalance] = useState(stored("balance", "1000"));
  const [percent, setPercent] = useState(stored("percent", "1"));
  const [rate, setRate] = useState("");
  const cross = !symbol.startsWith("USD") && symbol.slice(3, 6) !== "USD";
  const risk = (Number(balance) * Number(percent)) / 100;
  const out = entry && stop ? lotSize(symbol, entry, stop, risk, Number(rate) || undefined) : null;
  const field = (label: string, value: string, set: (v: string) => void, key?: string) => (
    <label>{label} <input value={value} style={{ width: 70 }}
      onChange={(e) => { set(e.target.value); if (key) localStorage.setItem(key, e.target.value); }} /></label>
  );
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "center", margin: "6px 0", flexWrap: "wrap" }}>
      {field("Balance $", balance, setBalance, "balance")}
      {field("Risk %", percent, setPercent, "percent")}
      {cross && field(`USD/${symbol.slice(3, 6)} rate`, rate, setRate)}
      {out && (out.lots >= 0.01
        ? <b>Lots: {out.lots.toFixed(2)} (loss at stop ${out.loss.toFixed(2)})</b>
        : <span className="err">Too risky: 0.01 lot loses ${out.minLoss.toFixed(2)}, your limit is ${risk.toFixed(2)}</span>)}
    </div>
  );
}
