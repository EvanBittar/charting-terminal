// Account currency is USD. Contract sizes are the common ones; brokers may differ.
const contract = (s: string) => (s.startsWith("XAU") ? 100 : s.startsWith("XAG") ? 5000 : 100000);

/** usdRate: how many units of the quote currency make 1 USD (only needed for crosses). */
export function lotSize(symbol: string, entry: number, stop: number, riskUsd: number, usdRate?: number) {
  const base = symbol.slice(0, 3), quote = symbol.slice(3, 6);
  const rate = quote === "USD" ? 1 : base === "USD" ? entry : usdRate;
  const distance = Math.abs(entry - stop);
  if (!rate || !distance || !(riskUsd > 0)) return null;
  const lossPerLot = (distance * contract(symbol)) / rate;
  const lots = Math.floor((riskUsd / lossPerLot) * 100 + 1e-9) / 100; // always round down
  return { lots, loss: lots * lossPerLot, minLoss: 0.01 * lossPerLot };
}
