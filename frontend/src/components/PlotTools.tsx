import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { fmtHz } from "../core/quality";
import { partitionFills } from "../charts/figures";
import { fmtHzShort } from "../core/quality";
import { frequencyPartitions, type Standards } from "../core/standards";
import { hasZoneNotes, ZoneTip } from "./ZoneInfo";

interface Props {
  std: Standards;
  /** id of the frequency partition drawn behind the curves */
  partition: string;
  onPartition: (id: string) => void;
  showPartition: boolean;
  onShowPartition: (v: boolean) => void;
  scale: "log" | "linear";
  onScale: (s: "log" | "linear") => void;
  /** Width of the measured curves, in px */
  lineWidth: number;
  onLineWidth: (w: number) => void;
  showPeaks: boolean;
  onShowPeaks: (v: boolean) => void;
  /** Back to the whole frequency range and the default zoom of every axis */
  onFit: () => void;
  /** Frequency range shown (Hz), undefined = whole range */
  xRange?: [number, number];
  onXRange: (r: [number, number] | null) => void;
  /** Frequency span of the measured data (Hz): zones are clipped to it when zoomed to */
  span: [number, number];
  /** Extra line under the key, e.g. what the DL/T 911 band labels mean */
  partitionNote?: string;
  /** Curves on the plot, each with its colour, so the user can pick another one */
  curves?: CurveSwatch[];
  /** New colour of a trace's curve; null goes back to the default colour */
  onColor?: (traceId: string, color: string | null) => void;
}

export interface CurveSwatch {
  id: string;
  name: string;
  color: string;
  dashed?: boolean;
  /** colour chosen by the user (not the default one) */
  custom: boolean;
}

/** Curve widths offered, in px; "Vừa" is the width the plots had before the choice existed */
export const LINE_WIDTHS: { w: number; label: string }[] = [
  { w: 1, label: "Mảnh" },
  { w: 1.6, label: "Vừa" },
  { w: 2.4, label: "Đậm" },
  { w: 3.2, label: "Rất đậm" },
];
export const DEFAULT_LINE_WIDTH = 1.6;

const WIDTH_KEY = "sfra.lineWidth";
/** Curve width chosen by the viewer, remembered in this browser and shared by the plot screens */
export function useLineWidth(): [number, (w: number) => void] {
  const [w, setW] = useState(() => {
    try {
      const v = Number(localStorage.getItem(WIDTH_KEY));
      return LINE_WIDTHS.some((o) => o.w === v) ? v : DEFAULT_LINE_WIDTH;
    } catch {
      return DEFAULT_LINE_WIDTH;
    }
  });
  const set = (v: number) => {
    setW(v);
    try {
      localStorage.setItem(WIDTH_KEY, String(v));
    } catch {
      /* private window: the choice lasts for this page only */
    }
  };
  return [w, set];
}

const range = (lo: number, hi: number) =>
  lo <= 0 ? `dưới ${fmtHzShort(hi)}` : Number.isFinite(hi) ? `${fmtHzShort(lo)} – ${fmtHzShort(hi)}` : `trên ${fmtHzShort(lo)}`;

/**
 * Plot settings, one labelled row each: frequency partition and the reference document it follows,
 * frequency axis, curve width, peak markers, curve colours, reset zoom.
 */
export default function PlotTools(p: Props) {
  const partitions = frequencyPartitions(p.std);
  const current = partitions.find((x) => x.id === p.partition) ?? partitions[0];
  const fills = current ? partitionFills(p.std, current.id) : [];
  return (
    <div className="plot-settings" role="group" aria-labelledby="plot-settings-title">
      <div className="plot-settings-head">
        <h3 id="plot-settings-title">Cài đặt đồ thị</h3>
        <button onClick={p.onFit}>Vừa khung</button>
      </div>
      <dl className="settings-rows">
        <dt>Phân vùng tần số</dt>
        <dd>
          <div className="partition-pick">
            <label className="check">
              <input type="checkbox" checked={p.showPartition} onChange={(e) => p.onShowPartition(e.target.checked)} /> Hiện
            </label>
            <select
              aria-label="Phân vùng theo tài liệu"
              value={current?.id ?? ""}
              disabled={!p.showPartition}
              onChange={(e) => p.onPartition(e.target.value)}
            >
              {partitions.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </div>
          {p.showPartition && current && (
            <>
              <ul className="zone-key" aria-label={`Phân vùng tần số: ${current.label}`}>
                {current.zones.map((z, i) => (
                  <li key={z.key}>
                    <span className="zone-swatch" style={{ background: fills[i] }} aria-hidden="true" />
                    <strong>{z.label}</strong> <span className="muted">{range(z.f_min, z.f_max)}</span>
                  </li>
                ))}
              </ul>
              <p className="muted small">
                Căn cứ: {current.source}. {p.std.frequency_partitions?.note ?? ""}
                {p.std.frequency_partitions?.note ? ". " : ""}
                {p.partitionNote}
              </p>
            </>
          )}
        </dd>

        <dt>Trục tần số</dt>
        <dd>
          <div className="seg" role="radiogroup" aria-label="Trục tần số">
            {(["log", "linear"] as const).map((s) => (
              <button key={s} role="radio" aria-checked={p.scale === s} className={p.scale === s ? "on" : ""} onClick={() => p.onScale(s)}>
                {s === "log" ? "Log" : "Tuyến tính"}
              </button>
            ))}
          </div>
        </dd>

        <dt>Độ dày nét</dt>
        <dd>
          <div className="seg" role="radiogroup" aria-label="Độ dày nét đường đo">
            {LINE_WIDTHS.map((o) => (
              <button
                key={o.w}
                role="radio"
                aria-checked={p.lineWidth === o.w}
                className={p.lineWidth === o.w ? "on" : ""}
                title={`${o.w} px`}
                onClick={() => p.onLineWidth(o.w)}
              >
                <span className="width-sample" style={{ borderTopWidth: Math.max(1, Math.round(o.w)) }} aria-hidden="true" />
                {o.label}
              </button>
            ))}
          </div>
        </dd>

        <dt>Zoom vùng</dt>
        <dd>
          <ZoomControls p={p} zones={current?.zones ?? []} />
        </dd>

        <dt>Đỉnh/hố</dt>
        <dd>
          <label className="check">
            <input type="checkbox" checked={p.showPeaks} onChange={(e) => p.onShowPeaks(e.target.checked)} /> Đánh dấu đỉnh và hố cộng hưởng
          </label>
        </dd>

        {p.curves && p.curves.length > 0 && (
          <>
            <dt>Màu đường đo</dt>
            <dd>
              <div className="curve-colors" role="group" aria-label="Màu đường đo">
                {p.curves.map((c) => (
                  <span key={c.id} className="curve-color">
                    <label title="Bấm để chọn màu">
                      <input
                        type="color"
                        value={c.color}
                        aria-label={`Màu của đường ${c.name}`}
                        onChange={(e) => p.onColor?.(c.id, e.target.value)}
                      />
                      <span className={c.dashed ? "curve-key test" : "curve-key base"} style={{ borderTopColor: c.color }} aria-hidden="true" />
                      {c.name}
                    </label>
                    {c.custom && (
                      <button type="button" className="link" onClick={() => p.onColor?.(c.id, null)}>
                        Mặc định
                      </button>
                    )}
                  </span>
                ))}
              </div>
            </dd>
          </>
        )}
      </dl>
      <p className="muted small settings-foot">
        Biên độ (trên) và góc pha (dưới) chung trục tần số: kéo chọn một vùng để phóng to cả hai.
        {p.showPeaks && <> Đỉnh/hố: ▲ đỉnh, ▼ hố; ký hiệu lớn là dịch ≥ ngưỡng, mất hoặc mới.</>}
      </p>
    </div>
  );
}

/** Zoom to a region of the current partition, to a typed range, or back to the whole range. */
function ZoomControls({ p, zones }: { p: Props; zones: { key: string; label: string; f_min: number; f_max: number }[] }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [lo, hi] = p.span;
  const clip = (z: { f_min: number; f_max: number }): [number, number] | null => {
    const a = Math.max(z.f_min, lo);
    const b = Math.min(z.f_max, hi);
    return b > a ? [a, b] : null;
  };
  const kHz = (s: string) => Number(s.trim().replace(",", ".")) * 1e3;
  const typed: [number, number] | null = (() => {
    const a = kHz(from);
    const b = kHz(to);
    return from && to && Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > a ? [a, b] : null;
  })();
  return (
    <div className="zoom-controls">
      <div className="zoom-zones">
        {zones.map((z) => {
          const r = clip(z);
          const on = Boolean(r && p.xRange && Math.abs(p.xRange[0] - r[0]) < 1e-6 * r[0] && Math.abs(p.xRange[1] - r[1]) < 1e-6 * r[1]);
          return (
            <button key={z.key} type="button" className={on ? "chip on" : "chip"} disabled={!r} title={z.label} onClick={() => r && p.onXRange(r)}>
              {z.key.length <= 3 ? z.key : z.label}
            </button>
          );
        })}
        <button type="button" className={p.xRange ? "chip" : "chip on"} onClick={() => p.onXRange(null)}>
          Toàn dải
        </button>
      </div>
      <form
        className="zoom-range"
        onSubmit={(e) => {
          e.preventDefault();
          if (typed) p.onXRange(typed);
        }}
      >
        <label>
          Từ <input inputMode="decimal" aria-label="Tần số đầu (kHz)" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="1" />
        </label>
        <label>
          đến <input inputMode="decimal" aria-label="Tần số cuối (kHz)" value={to} onChange={(e) => setTo(e.target.value)} placeholder="100" />
        </label>
        <span>kHz</span>
        <button type="submit" disabled={!typed}>
          Zoom
        </button>
      </form>
      <p className="muted small">
        {p.xRange ? `Đang xem ${fmtHz(p.xRange[0])} – ${fmtHz(p.xRange[1])}.` : "Đang xem toàn dải."} Có thể kéo chọn một vùng trên giản đồ để
        zoom; nháy đúp để về toàn dải.
      </p>
    </div>
  );
}

/**
 * The analysis area: plot settings (left) and the influence of the frequency zones (right), two
 * columns of the same height, above the plots, all in one frame.
 */
const PANEL_KEY = "sfra.plotPanel";

/** Settings column and zone notes, remembered in this browser */
function usePanelPrefs(): [{ settings: boolean; zones: boolean }, (p: { settings: boolean; zones: boolean }) => void] {
  const [prefs, setPrefs] = useState(() => {
    try {
      const v = JSON.parse(localStorage.getItem(PANEL_KEY) ?? "null");
      return { settings: v?.settings === true, zones: v?.zones === true };
    } catch {
      return { settings: false, zones: false };
    }
  });
  const save = (p: { settings: boolean; zones: boolean }) => {
    setPrefs(p);
    try {
      localStorage.setItem(PANEL_KEY, JSON.stringify(p));
    } catch {
      /* not remembered: both off next time */
    }
  };
  return [prefs, save];
}

const GearIcon = (
  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);
const ZoneIcon = (
  <svg viewBox="0 0 24 24" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 20V6M10 20V6M16 20V6M20 20V6" opacity=".45" />
    <rect x="10" y="4" width="6" height="16" rx="1" />
    <path d="M13 9v.01M13 12v4" />
  </svg>
);

/**
 * Plots of the analysis screens, full width. A right click on them (or the two buttons above them)
 * opens a menu: the plot settings as a column on the left, and the note of the frequency zone
 * under the mouse, shown next to the pointer.
 */
export function PlotPanel({ tools, hoverF, bar, children }: {
  tools: Props;
  hoverF: number | null;
  /** controls of the screen, in place of the hint about the right-click menu */
  bar?: ReactNode;
  children: ReactNode;
}) {
  const [prefs, setPrefs] = usePanelPrefs();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const zonesAvailable = hasZoneNotes(tools.std);

  // the menu closes on a click elsewhere, Escape, scrolling or resizing
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "mousedown" && menuRef.current?.contains(e.target as Node)) return;
      setMenu(null);
    };
    // attached once the press that opened the menu is over, or that same press would close it
    const later = setTimeout(() => {
      window.addEventListener("mousedown", close);
      window.addEventListener("keydown", close);
      window.addEventListener("scroll", close, true);
      window.addEventListener("resize", close);
      menuRef.current?.querySelector<HTMLElement>("[role=menuitemcheckbox]")?.focus();
    }, 0);
    return () => {
      clearTimeout(later);
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  const openAt = (x: number, y: number) => {
    const W = 300;
    setMenu({ x: Math.min(x, window.innerWidth - W - 8), y: Math.min(y, window.innerHeight - 120) });
  };
  // Plotly covers the page with a drag layer once a button is pressed, so the context-menu event
  // lands on that layer, not on the plot: the menu opens on the right button press instead, and
  // the browser's own menu that follows is suppressed
  const onPress = (e: MouseEvent) => {
    if (e.button !== 2) return;
    openAt(e.clientX, e.clientY);
    document.addEventListener("contextmenu", (ev) => ev.preventDefault(), { once: true, capture: true });
  };
  // the context-menu key (or Shift+F10) on a focused plot
  const onContext = (e: MouseEvent) => {
    e.preventDefault();
    if (!menu) openAt(e.clientX, e.clientY);
  };
  const toggle = (key: "settings" | "zones") => {
    setPrefs({ ...prefs, [key]: !prefs[key] });
    setMenu(null);
  };

  return (
    <section className={prefs.settings ? "analysis-frame with-settings" : "analysis-frame"} aria-label="Phân tích giản đồ">
      {prefs.settings && (
        <aside className="settings-col" aria-label="Cài đặt đồ thị">
          <button type="button" className="link settings-close" onClick={() => setPrefs({ ...prefs, settings: false })}>
            Ẩn cài đặt
          </button>
          <PlotTools {...tools} />
        </aside>
      )}
      <div className="plot-main">
        <div className="plot-bar">
          {bar ?? <span className="muted small">Nhấp chuột phải vào giản đồ để mở menu.</span>}
          <span className="plot-bar-tools">
            <button
              type="button"
              className={prefs.settings ? "tool-btn on" : "tool-btn"}
              aria-pressed={prefs.settings}
              aria-label="Cài đặt đồ thị"
              data-tip="Cài đặt đồ thị"
              onClick={() => toggle("settings")}
            >
              {GearIcon}
            </button>
            {zonesAvailable && (
              <button
                type="button"
                className={prefs.zones ? "tool-btn on" : "tool-btn"}
                aria-pressed={prefs.zones}
                aria-label="Giải thích vùng tần số khi trỏ chuột"
                data-tip="Giải thích vùng tần số"
                onClick={() => toggle("zones")}
              >
                {ZoneIcon}
              </button>
            )}
          </span>
        </div>
        <div
          className="plot-stage"
          onMouseDownCapture={onPress}
          onContextMenu={onContext}
          onMouseMove={(e) => prefs.zones && setPointer({ x: e.clientX, y: e.clientY })}
          onMouseLeave={() => setPointer(null)}
        >
          {children}
        </div>
      </div>
      {prefs.zones && pointer && hoverF !== null && !menu && <ZoneTip std={tools.std} freq={hoverF} x={pointer.x} y={pointer.y} />}
      {menu && (
        <div ref={menuRef} className="plot-menu" role="menu" aria-label="Giản đồ" style={{ left: menu.x, top: menu.y }}>
          <button type="button" role="menuitemcheckbox" aria-checked={prefs.settings} onClick={() => toggle("settings")}>
            <span className="check-mark" aria-hidden>
              {prefs.settings ? "✓" : ""}
            </span>
            <span>
              Cài đặt đồ thị
              <small>Cột bên trái: dải tần, thang, cỡ nét, đỉnh, zoom, màu</small>
            </span>
          </button>
          {zonesAvailable && (
            <button type="button" role="menuitemcheckbox" aria-checked={prefs.zones} onClick={() => toggle("zones")}>
              <span className="check-mark" aria-hidden>
                {prefs.zones ? "✓" : ""}
              </span>
              <span>
                Giải thích vùng tần số
                <small>Trỏ chuột vào vùng nào thì hiện thông tin vùng đó</small>
              </span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
