/** Plotly figures shared by the detail screen and the Word report. */
import type { PairResult } from "../core/analysis";
import type { Extremum, PeakAnalysis } from "../core/peaks";
import { dayKey } from "../core/pairing";
import { frequencyPartitions, type Standards } from "../core/standards";
import type { Trace } from "../core/types";

export interface Figure {
  data: Record<string, unknown>[];
  layout: Record<string, unknown>;
}

const BAND_FILL: Record<string, string> = {
  LF: "rgba(30,78,121,0.055)",
  MF: "rgba(46,125,79,0.06)",
  HF: "rgba(143,106,0,0.07)",
};
export const BASELINE_COLOR = "#1e4e79";
export const TEST_COLOR = "#c0392b";
const EXTRA_COLORS = ["#5e4794", "#2e7d4f", "#8f6a00", "#0f7c8c", "#9c3d6f", "#59636e"];

/** Colours chosen by the user, per trace id; a trace without one keeps the colour of its role. */
export type TraceColors = Record<string, string>;

/** Colour of a curve: the user's choice for that trace, else baseline blue, test red, or the extras palette. */
export function curveColor(t: Trace, role: "baseline" | "test" | number, colors?: TraceColors): string {
  return colors?.[t.id] ?? (role === "baseline" ? BASELINE_COLOR : role === "test" ? TEST_COLOR : EXTRA_COLORS[role % EXTRA_COLORS.length]);
}

const sessionLabel = (t: Trace) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey(t.testDate));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "?";
};

type RGBA = [number, number, number, number];
// regions of a partition, in order from low to high frequency: [r, g, b, alpha], strong enough to
// read as regions behind the curves
const PALETTE: RGBA[] = [
  [201, 156, 52, 0.22],
  [124, 98, 184, 0.2],
  [52, 120, 170, 0.15],
  [110, 120, 132, 0.26],
  [46, 125, 79, 0.16],
];
const paletteAt = (i: number): RGBA => PALETTE[i % PALETTE.length];

/** Fill colour of each region of a partition, in order, for keys drawn outside the chart */
export function partitionFills(std: Standards, id: string): string[] {
  const p = frequencyPartitions(std).find((x) => x.id === id);
  if (!p) return [];
  return p.zones.map((z, i) => (id === "dlt911" ? (BAND_FILL[z.key] ?? "rgba(0,0,0,0.04)") : rgba(paletteAt(i))));
}
const rgba = ([r, g, b, a]: [number, number, number, number]) => `rgba(${r},${g},${b},${a.toFixed(3)})`;
const mix = (a: [number, number, number, number], b: [number, number, number, number], t: number) =>
  a.map((v, i) => v + (b[i] - v) * t) as [number, number, number, number];
/** Half width of the blend between two neighbouring zones: decades on a log axis, share of the span on a linear one */
const BLEND_LOG = 0.12;
const BLEND_LIN = 0.015;
const BLEND_STEPS = 8;

/** What is drawn behind the curves: a frequency partition (its id in standards.yaml), or "none". */
export type Backdrop = string;

export interface PlotOptions {
  scale?: "log" | "linear";
  backdrop?: Backdrop;
  /** Text and colour written in each DL/T 911 band, e.g. the band's Rxy */
  bandLabels?: Record<string, { text: string; color: string }>;
  /** Paper heights (0 bottom, 1 top) where region labels are written; one per stacked plot */
  labelRows?: number[];
  /** Curve colours chosen by the user, per trace id */
  colors?: TraceColors;
  /** Width of the measured curves in px (extra curves are drawn a little thinner) */
  lineWidth?: number;
  /** Frequency range shown, in Hz (zoom); undefined shows the whole range */
  xRange?: [number, number];
}

interface Region {
  key: string;
  label: string;
  lo: number;
  hi: number;
  fill: string;
  rgba?: [number, number, number, number];
}

// Regions may run from 0 Hz to infinity: clip them to the measured range so they can be drawn on a log axis.
// The DL/T 911 bands keep their own light fills and carry the band's Rxy as label.
function regions(std: Standards, opt: PlotOptions, fLo: number, fHi: number): Region[] {
  const id = opt.backdrop ?? "dlt911";
  const p = frequencyPartitions(std).find((x) => x.id === id);
  if (!p) return [];
  return p.zones
    .map((z, i) => {
      if (id === "dlt911") {
        return { key: z.key, label: opt.bandLabels?.[z.key]?.text ?? z.key, lo: z.f_min, hi: z.f_max, fill: BAND_FILL[z.key] ?? "rgba(0,0,0,0.04)" };
      }
      const c = paletteAt(i);
      return { key: z.key, label: z.label, lo: Math.max(z.f_min, fLo), hi: Math.min(z.f_max, fHi), fill: rgba(c), rgba: c };
    })
    .filter((z) => z.hi > z.lo);
}

// On a log axis Plotly takes shape x in data units but annotation x in log10 units.
function backdrop(std: Standards, opt: PlotOptions, fLo: number, fHi: number) {
  const log = (opt.scale ?? "log") === "log";
  const list = regions(std, opt, fLo, fHi);
  const pos = (f: number) => (log ? Math.log10(f) : f);
  // an IEC zone label wider than its zone would run into the next one; DL/T band labels carry Rxy and always show
  const plain = (opt.backdrop ?? "dlt911") !== "dlt911";
  const wide = (z: Region) => !plain || (pos(z.hi) - pos(z.lo)) / (pos(fHi) - pos(fLo)) >= 0.06;
  const from = (v: number) => (log ? 10 ** v : v);
  const rect = (x0: number, x1: number, fill: string) => ({
    type: "rect", xref: "x", yref: "paper", x0, x1, y0: 0, y1: 1, fillcolor: fill, line: { width: 0 }, layer: "below",
  });
  const shapes: Record<string, unknown>[] = [];
  if (plain) {
    // touching regions fade into each other over a short stretch around the boundary instead of a hard edge
    const half = log ? BLEND_LOG : BLEND_LIN * (fHi - fLo);
    list.forEach((z, i) => {
      const prev = list[i - 1]?.hi === z.lo ? list[i - 1] : undefined;
      const next = list[i + 1]?.lo === z.hi ? list[i + 1] : undefined;
      const lo = prev ? Math.min(pos(z.lo) + half, (pos(z.lo) + pos(z.hi)) / 2) : pos(z.lo);
      const hi = next ? Math.max(pos(z.hi) - half, (pos(z.lo) + pos(z.hi)) / 2) : pos(z.hi);
      shapes.push(rect(from(lo), from(hi), z.fill));
      if (next && z.rgba && next.rgba) {
        const b = pos(z.hi);
        const end = Math.min(b + half, (pos(next.lo) + pos(next.hi)) / 2);
        for (let k = 0; k < BLEND_STEPS; k++) {
          const a = hi + ((end - hi) * k) / BLEND_STEPS;
          const c = hi + ((end - hi) * (k + 1)) / BLEND_STEPS;
          shapes.push(rect(from(a), from(c), rgba(mix(z.rgba, next.rgba, (k + 0.5) / BLEND_STEPS))));
        }
      }
    });
  } else {
    for (const z of list) shapes.push(rect(z.lo, z.hi, z.fill));
  }
  const rows = opt.labelRows ?? [0.995];
  return {
    shapes,
    annotations: rows.flatMap((y) =>
      list.filter(wide).map((z) => ({
        xref: "x", yref: "paper", x: log ? (Math.log10(z.lo) + Math.log10(z.hi)) / 2 : (z.lo + z.hi) / 2, y, yanchor: "top",
        text: z.label, showarrow: false,
        font: { size: 12, color: opt.bandLabels?.[z.key]?.color ?? (plain ? "#2f3b47" : "#6a7682") },
        // a light plate behind the label keeps it readable where curves and peak markers run through it
        bgcolor: "rgba(255,255,255,0.8)", borderpad: 2,
      })),
    ),
  };
}

const span = (traces: Trace[]): [number, number] => {
  const all = traces.flatMap((t) => [t.freq[0], t.freq[t.freq.length - 1]]);
  return [Math.min(...all), Math.max(...all)];
};

const AXIS = {
  title: { text: "Tần số (Hz)" }, exponentformat: "SI", gridcolor: "#e3e7eb",
  linecolor: "#b9c1c9", minor: { showgrid: true, gridcolor: "#f1f3f5" },
};
function xAxisOf(opt: PlotOptions) {
  const log = (opt.scale ?? "log") === "log";
  const zoom = opt.xRange
    ? { range: log ? opt.xRange.map((f) => Math.log10(f)) : [...opt.xRange], autorange: false }
    : {};
  return { ...AXIS, type: log ? "log" : "linear", ...zoom };
}

type TwoTraces = Pick<PairResult, "baseline" | "test">;
/** Curve names: baseline/test by default, or e.g. ["Pha A", "Pha B"] for a reference comparison */
export type CurveNames = [string, string];

/** Name shown in the legend for an extra curve (another session or phase) */
export const extraName = (t: Trace) => `${sessionLabel(t)} ${t.label}`;

function curves(r: TwoTraces, extras: Trace[], y: (t: Trace) => number[], base: number, names?: CurveNames, opt: PlotOptions = {}) {
  const { colors } = opt;
  const width = opt.lineWidth ?? base;
  const thin = opt.lineWidth ? Math.max(1, opt.lineWidth * 0.75) : 1.2;
  return [
    { x: r.baseline.freq, y: y(r.baseline), name: names?.[0] ?? `Baseline ${sessionLabel(r.baseline)}`, mode: "lines",
      line: { color: curveColor(r.baseline, "baseline", colors), width } },
    { x: r.test.freq, y: y(r.test), name: names?.[1] ?? `Lần đo ${sessionLabel(r.test)}`, mode: "lines",
      line: { color: curveColor(r.test, "test", colors), width, dash: "dash" } },
    ...extras.map((t, i) => ({
      x: t.freq, y: y(t), name: extraName(t), mode: "lines",
      line: { width: thin, color: curveColor(t, i, colors) },
    })),
  ];
}

export function magnitudeFigure(r: TwoTraces, std: Standards, extras: Trace[] = [], names?: CurveNames, opt: PlotOptions = {}): Figure {
  return {
    data: curves(r, extras, (t) => t.magDb, 1.6, names, opt),
    layout: {
      xaxis: xAxisOf(opt), yaxis: { title: { text: "Biên độ (dB)" }, gridcolor: "#e3e7eb" },
      ...backdrop(std, opt, ...span([r.baseline, r.test, ...extras])),
    },
  };
}

export function phaseFigure(r: TwoTraces, std: Standards, extras: Trace[] = [], names?: CurveNames, opt: PlotOptions = {}): Figure {
  return {
    data: curves(r, extras, (t) => t.phaseDeg, 1.4, names, opt),
    layout: {
      xaxis: xAxisOf(opt), yaxis: { title: { text: "Góc pha (°)" }, range: [-185, 185], dtick: 45, gridcolor: "#e3e7eb" },
      ...backdrop(std, opt, ...span([r.baseline, r.test, ...extras])),
    },
  };
}

/**
 * Magnitude above phase on one shared frequency axis, so zooming one zooms both.
 * Peak markers, when given, go on the magnitude row.
 */
export function bodeFigure(
  r: TwoTraces, std: Standards, extras: Trace[] = [], names?: CurveNames, markers: Record<string, unknown>[] = [], opt: PlotOptions = {},
): Figure {
  const mag = curves(r, extras, (t) => t.magDb, 1.6, names, opt).map((c) => ({ ...c, legendgroup: c.name, yaxis: "y" }));
  const phase = curves(r, extras, (t) => t.phaseDeg, 1.4, names, opt).map((c) => ({ ...c, legendgroup: c.name, showlegend: false, yaxis: "y2" }));
  return {
    data: [...mag, ...markers.map((m) => ({ ...m, yaxis: "y" })), ...phase],
    layout: {
      xaxis: { ...xAxisOf(opt), anchor: "y2" },
      yaxis: { title: { text: "Biên độ (dB)" }, gridcolor: "#e3e7eb", domain: [0.53, 1] },
      yaxis2: { title: { text: "Góc pha (°)" }, range: [-185, 185], dtick: 90, gridcolor: "#e3e7eb", domain: [0, 0.45] },
      ...backdrop(std, { ...opt, labelRows: opt.labelRows ?? (opt.backdrop && !["dlt911", "none"].includes(opt.backdrop) ? [0.995, 0.445] : [0.995]) }, ...span([r.baseline, r.test, ...extras])),
    },
  };
}

/**
 * One tall magnitude plot with a smaller one below on the same frequency axis:
 * the difference between the two curves, or the phase.
 */
export function detailFigure(
  r: TwoTraces & Pick<PairResult, "aligned">, std: Standards, lower: "diff" | "phase",
  extras: Trace[] = [], markers: Record<string, unknown>[] = [], opt: PlotOptions = {},
): Figure {
  const bode = bodeFigure(r, std, extras, undefined, markers, { ...opt, labelRows: [0.995] });
  const { yaxis, yaxis2 } = bode.layout as Record<string, Record<string, unknown>>;
  const layout = {
    ...bode.layout,
    xaxis: { ...(bode.layout.xaxis as object), title: { text: "Tần số (Hz)", standoff: 6 } },
    margin: { l: 62, r: 14, t: 24, b: 56 },
    legend: { orientation: "h", y: 1.01, yanchor: "bottom", x: 0 },
    yaxis: { ...yaxis, domain: [0.34, 1] },
    yaxis2: { ...yaxis2, domain: [0, 0.27] },
  };
  if (lower === "phase") return { data: bode.data, layout };
  const diff = diffFigure(r, std, opt);
  // curves that agree within 1 dB keep a ±1 dB scale: autorange would blow rounding noise up to full height
  const { xDb, yDb } = r.aligned;
  const small = yDb.every((v, i) => !(Math.abs(v - xDb[i]) > 1));
  return {
    data: [...bode.data.filter((d) => (d as { yaxis?: string }).yaxis !== "y2"), ...diff.data.map((d) => ({ ...(d as object), showlegend: false, yaxis: "y2" }))],
    layout: { ...layout, yaxis2: { ...(diff.layout.yaxis as object), title: { text: "ΔdB" }, domain: [0, 0.27], ...(small ? { range: [-1.1, 1.1] } : {}) } },
  };
}

export function diffFigure(r: Pick<PairResult, "aligned">, std: Standards, opt: PlotOptions = {}): Figure {
  const a = r.aligned;
  return {
    data: [{ x: a.freq, y: a.yDb.map((v, i) => v - a.xDb[i]), name: "ΔdB = Y − X", mode: "lines", line: { color: "#44515e", width: opt.lineWidth ?? 1.2 } }],
    layout: {
      xaxis: xAxisOf(opt),
      yaxis: { title: { text: "ΔdB (lần đo − baseline)" }, zeroline: true, zerolinecolor: "#8b959e", gridcolor: "#e3e7eb" },
      ...backdrop(std, opt, a.freq[0], a.freq[a.freq.length - 1]), showlegend: false,
    },
  };
}

/** Marker traces for detected peaks / notches, in the colour of their curve; flagged shifts and lost/new extrema drawn larger. */
export function peakMarkers(
  pa: PeakAnalysis, names: CurveNames = ["baseline", "lần đo"], colors: [string, string] = [BASELINE_COLOR, TEST_COLOR],
): Record<string, unknown>[] {
  const flagged = new Set(pa.matches.filter((m) => m.status !== "ok").flatMap((m) => [m.ref, m.test]).filter(Boolean));
  const trace = (list: Extremum[], name: string, color: string) => ({
    x: list.map((e) => e.freq), y: list.map((e) => e.db), name, mode: "markers", hoverinfo: "x+y+name",
    marker: {
      color, symbol: list.map((e) => (e.kind === "peak" ? "triangle-up" : "triangle-down")),
      size: list.map((e) => (flagged.has(e) ? 11 : 6)), line: { width: list.map((e) => (flagged.has(e) ? 1.5 : 0)), color: "#111827" },
    },
  });
  return [trace(pa.ref, `Đỉnh/hố ${names[0]}`, colors[0]), trace(pa.test, `Đỉnh/hố ${names[1]}`, colors[1])];
}

/** Layout overrides for static images in the report (print fonts, white background). */
export const REPORT_LAYOUT = {
  font: { family: "Times New Roman, serif", size: 17, color: "#111827" },
  paper_bgcolor: "#ffffff",
  plot_bgcolor: "#ffffff",
  margin: { l: 70, r: 20, t: 40, b: 56 },
  legend: { orientation: "h", y: 1.13, x: 0 },
  showlegend: true,
};
