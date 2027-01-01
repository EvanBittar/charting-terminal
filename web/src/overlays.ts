import { registerOverlay } from "klinecharts";

type XY = { x: number; y: number };
const line = (a: XY, b: XY, color: string, size = 1) =>
  ({ type: "line", attrs: { coordinates: [a, b] }, styles: { color, size } });
const box = (a: XY, b: XY, color: string, border = color) => ({ type: "rect",
  attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) },
  styles: { style: "stroke_fill", color, borderColor: border } });
const text = (x: number, y: number, value: string, color: string) => ({ type: "text", ignoreEvent: true,
  attrs: { x, y, text: value, align: "left", baseline: "bottom" },
  styles: { color, backgroundColor: "transparent", borderColor: "transparent" } });
const base = { needDefaultPointFigure: true, needDefaultXAxisFigure: false, needDefaultYAxisFigure: true };

// Long / short position: click entry, then stop, then target
registerOverlay({ ...base, name: "position", totalStep: 4,
  createPointFigures: ({ coordinates: [e, s, t], overlay: { points } }) => {
    if (!s) return [];
    const right = (t ?? s).x, left = { x: e.x, y: e.y };
    const figures = [box(left, { x: right, y: s.y }, "rgba(242,54,69,0.2)"), line(e, { x: right, y: e.y }, "#aaa")];
    if (!t) return figures;
    const [entry, stop, target] = points.map((p) => p.value!);
    const rr = Math.abs((target - entry) / (entry - stop));
    return [...figures, box(left, { x: right, y: t.y }, "rgba(8,153,129,0.2)"),
      text(Math.min(e.x, right) + 4, e.y - 2, `${stop < entry ? "Long" : "Short"}  R:R ${rr.toFixed(2)}`, "#ddd")];
  },
});

// Dealing-range levels: click level 1, then level 0
registerOverlay({ ...base, name: "levels", totalStep: 3,
  createPointFigures: ({ coordinates: [a, b] }) =>
    !b ? [] : ([[1, "#2962ff"], [0.666, "#00bcd4"], [0.5, "#089981"], [0.333, "#4caf50"], [0, "#4caf50"]] as const)
      .flatMap(([level, color]) => {
        const y = b.y + (a.y - b.y) * level, x = Math.min(a.x, b.x);
        return [line({ x, y }, { x: Math.max(a.x, b.x), y }, color), text(x - 34, y + 6, String(level), color)];
      }),
});

registerOverlay({ ...base, name: "midRect", totalStep: 3,
  createPointFigures: ({ coordinates: [a, b] }) => !b ? [] :
    [box(a, b, "rgba(255,126,33,0.06)", "#ff7e21"), line({ x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 }, "#ffeb3b")],
});

// Four-point path ending in an arrow
registerOverlay({ ...base, name: "arrowPath", totalStep: 5,
  createPointFigures: ({ coordinates: c }) => {
    const figures = c.slice(1).map((p, i) => line(c[i], p, "#7e57c2", 3));
    if (c.length === 4) {
      const [from, tip] = [c[2], c[3]], angle = Math.atan2(tip.y - from.y, tip.x - from.x);
      for (const side of [-0.5, 0.5])
        figures.push(line(tip, { x: tip.x - 14 * Math.cos(angle + side), y: tip.y - 14 * Math.sin(angle + side) }, "#7e57c2", 3));
    }
    return figures;
  },
});
