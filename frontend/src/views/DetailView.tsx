import { useEffect, useMemo, useRef, useState } from "react";
import { curveColor, detailFigure, extraName, peakMarkers, type Backdrop, type PlotOptions, type TraceColors } from "../charts/figures";
import { PeakTable, Tb812Table } from "../components/IndexTables";
import Plot from "../components/Plot";
import { PlotPanel, useLineWidth, type CurveSwatch } from "../components/PlotTools";
import IeeeMatch from "../components/IeeeMatch";
import { DateTimeInput } from "../components/DateTime";
import { TAB_ICONS, TOOL_ICONS } from "../components/Icons";
import { InternalTag, LevelBadge, Warnings } from "../components/common";
import type { PairResult } from "../core/analysis";
import { bandLevel, levelConditions } from "../core/dlt911";
import { pairedName, dayKey, measurementConfig, type PairRow, type TransformerGroup } from "../core/pairing";
import { fmtHz, fmtHzShort } from "../core/quality";
import { fmtNum } from "../core/rules";
import type { Standards } from "../core/standards";
import type { Trace } from "../core/types";
import { sessionLabel, type RowResult } from "../workspace";

interface Props {
  std: Standards;
  group: TransformerGroup;
  results: RowResult[];
  rowKey: string;
  traces: Trace[];
  onSelect: (rowKey: string) => void;
  /** Use another file of this measurement as baseline or test */
  onPick: (rowKey: string, field: "baselineId" | "testId", id: string) => void;
  /** Measurement times entered by the user (null restores the file's) */
  onSetDates: (edits: [string, Date | null][]) => void;
  /** Curve colours chosen by the user, per trace id */
  colors: TraceColors;
  onColor: (traceId: string, color: string | null) => void;
}

// verdict colours come from the stylesheet tokens (--v-normal, ...), so the chart matches the tables
const levelColor = (id: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(`--v-${id}`).trim() || "#44515e";

type Tab = "compare" | "dlt911" | "ieee" | "peaks" | "tb812";

/** short label on the tab, the full name in its tooltip */
const TABS: { id: Tab; label: string; tip: string }[] = [
  { id: "compare", label: "Bode", tip: "So sánh giản đồ Bode" },
  { id: "dlt911", label: "DL/T 911", tip: "Hệ số tương quan Rxy theo DL/T 911-2004" },
  { id: "ieee", label: "IEEE", tip: "Đối chiếu dạng hư hỏng theo IEEE C57.149" },
  { id: "peaks", label: "Đỉnh", tip: "Đỉnh cộng hưởng" },
  { id: "tb812", label: "TB 812", tip: "Chỉ số CIGRE TB 812" },
];

const shortName = (t: Trace) => `${sessionLabel(dayKey(t.testDate))} ${t.label}`;

export default function DetailView({ std, group, results, rowKey, traces, onSelect, onPick, onSetDates, colors, onColor }: Props) {
  const [tab, setTab] = useState<Tab>("compare");
  const picker = useRef<HTMLSelectElement>(null);
  // another measurement shown: the picker lights up for a moment (not on first display)
  const [flash, setFlash] = useState(false);
  const shown = useRef(rowKey);
  useEffect(() => {
    if (shown.current === rowKey) return;
    shown.current = rowKey;
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 900);
    return () => clearTimeout(t);
  }, [rowKey]);
  const [extra, setExtra] = useState<string[]>([]);
  const [showPeaks, setShowPeaks] = useState(true);
  const [partition, setPartition] = useState<Backdrop>("dlt911");
  const [showPartition, setShowPartition] = useState(true);
  /** what the smaller plot shows under the magnitude */
  const [lower, setLower] = useState<"diff" | "phase">("diff");
  const { height, narrow } = usePlotSize();
  const [hoverF, setHoverF] = useState<number | null>(null);
  const backdrop: Backdrop = showPartition ? partition : "none";
  const [scale, setScale] = useState<"log" | "linear">("log");
  const [lineWidth, setLineWidth] = useLineWidth();
  // frequency range shown by both plots; null = whole range
  const [xRange, setXRange] = useState<[number, number] | null>(null);
  // remounting the plot is the reset to the full frequency range
  const [fit, setFit] = useState(0);
  const byId = useMemo(() => new Map(traces.map((t) => [t.id, t])), [traces]);
  const ok = results.filter((r) => r.result);
  const idx = ok.findIndex((r) => r.row.key === rowKey);
  const rr = ok[idx];
  const r = rr?.result as PairResult | undefined;
  const others = useMemo(
    () => traces.filter((t) => t.transformerKey === group.key && t.id !== r?.baseline.id && t.id !== r?.test.id),
    [traces, group.key, r],
  );

  const plots = useMemo(() => {
    if (!r) return null;
    const extras = extra.map((id) => traces.find((t) => t.id === id)).filter(Boolean) as Trace[];
    const bandLabels: PlotOptions["bandLabels"] = {};
    for (const b of Object.values(r.bands)) {
      const lv = bandLevel(b.band, b.rxy, std);
      bandLabels[b.band] = { text: narrow ? `<b>${b.band}</b>` : `<b>${b.band}</b><br>R${b.band} ${fmtNum(b.rxy, std, 2)}`, color: levelColor(lv?.id ?? "insufficient") };
    }
    const opt: PlotOptions = { backdrop, scale, bandLabels, colors, lineWidth, xRange: xRange ?? undefined };
    const pair: [string, string] = [curveColor(r.baseline, "baseline", colors), curveColor(r.test, "test", colors)];
    const swatches: CurveSwatch[] = [
      { id: r.baseline.id, name: "Baseline", color: pair[0], custom: r.baseline.id in colors },
      { id: r.test.id, name: "Lần đo", color: pair[1], dashed: true, custom: r.test.id in colors },
      ...extras.map((t, i) => ({ id: t.id, name: extraName(t), color: curveColor(t, i, colors), custom: t.id in colors })),
    ];
    // on a phone the key of the markers would take a third of the plot
    const markers = showPeaks ? peakMarkers(r.peaks, undefined, pair).map((m) => (narrow ? { ...m, showlegend: false } : m)) : [];
    return {
      figure: detailFigure(r, std, lower, extras, markers, opt),
      swatches,
    };
  }, [r, lower, narrow, extra, traces, std, showPeaks, backdrop, scale, colors, lineWidth, xRange]);

  const go = (i: number) => {
    onSelect(ok[i].row.key);
    requestAnimationFrame(() => picker.current?.focus());
  };

  const wholeRange = () => {
    setXRange(null);
    setFit((n) => n + 1);
  };

  if (!r || !plots) return <div className="view"><p>Chưa chọn phép đo.</p></div>;

  return (
    <div className="view detail-view">
      <header className="view-head">
        {/* the measurement is picked in the heading itself; the picker lights up when it changes */}
        <div className="pick-head">
          <h1 id="pick-label">Phép đo</h1>
          <span className="pick-stepper">
            <button type="button" className="pick-step" disabled={idx <= 0} onClick={() => go(idx - 1)} aria-label="Phép đo trước" title="Phép đo trước">
              {TOOL_ICONS.prev}
            </button>
            <select
              ref={picker}
              className={flash ? "pick-select flash" : "pick-select"}
              aria-labelledby="pick-label"
              value={rowKey}
              onChange={(e) => onSelect(e.target.value)}
            >
              {ok.map((o) => (
                <option key={o.row.key} value={o.row.key}>
                  {o.row.index !== null ? `${o.row.index}: ` : ""}
                  {o.row.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="pick-step"
              disabled={idx >= ok.length - 1}
              onClick={() => go(idx + 1)}
              aria-label="Phép đo sau"
              title="Phép đo sau"
            >
              {TOOL_ICONS.next}
            </button>
          </span>
          <span className="muted small pick-count">
            {idx + 1}/{ok.length}
          </span>
          <LevelBadge c={r.classification} />
          <span className="pick-action">
            {r.action}. <InternalTag />
          </span>
        </div>
      </header>

      <div className="detail-work">
        <div className="detail-main card">
        <div className="tabs" role="tablist" aria-label="Nội dung phép đo">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`panel-${t.id}`}
              className={tab === t.id ? "tab on" : "tab"}
              title={t.tip}
              onClick={() => setTab(t.id)}
            >
              {TAB_ICONS[t.id]}
              <span>{t.label}</span>
            </button>
          ))}
        </div>

        <section className="tab-panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
          {tab === "compare" && (
            <>
              <PlotPanel
                hoverF={hoverF}
                bar={
                  <div className="plot-quick">
                    <Choice label="Trục tần số" value={scale} onChange={setScale} options={[["log", "Log"], ["linear", "Tuyến tính"]]} />
                    <Choice label="Đồ thị phụ" value={lower} onChange={setLower} options={[["diff", "Hiệu số ΔdB"], ["phase", "Góc pha"]]} />
                    <button type="button" aria-pressed={showPartition} onClick={() => setShowPartition(!showPartition)}>
                      Phân vùng
                    </button>
                    <button type="button" disabled={!xRange} onClick={wholeRange}>
                      Toàn dải
                    </button>
                  </div>
                }
                tools={{
                  std,
                  partition,
                  onPartition: setPartition,
                  showPartition,
                  onShowPartition: setShowPartition,
                  scale,
                  onScale: setScale,
                  lineWidth,
                  onLineWidth: setLineWidth,
                  showPeaks,
                  onShowPeaks: setShowPeaks,
                  onFit: wholeRange,
                  xRange: xRange ?? undefined,
                  onXRange: setXRange,
                  span: [Math.min(r.baseline.freq[0], r.test.freq[0]), Math.max(r.baseline.freq[r.baseline.freq.length - 1], r.test.freq[r.test.freq.length - 1])],
                  partitionNote: backdrop === "dlt911" ? "Mỗi dải ghi Rxy, tô màu theo mức Bảng A.1." : undefined,
                  curves: plots.swatches,
                  onColor,
                }}
              >
                <Plot key={fit} data={plots.figure.data} layout={plots.figure.layout} height={height} onHoverX={setHoverF} onXRange={setXRange} />
              </PlotPanel>
              {others.length > 0 && (
                <details>
                  <summary>Thêm đường của kỳ khác hoặc pha khác lên đồ thị ({extra.length} đã chọn)</summary>
                  <div className="overlay-list">
                    {others.map((t) => (
                      <label key={t.id} className="check">
                        <input
                          type="checkbox"
                          checked={extra.includes(t.id)}
                          onChange={(e) => setExtra(e.target.checked ? [...extra, t.id] : extra.filter((x) => x !== t.id))}
                        />
                        {shortName(t)} <span className="muted">({t.sourceName})</span>
                      </label>
                    ))}
                  </div>
                </details>
              )}
            </>
          )}

          {tab === "dlt911" && <Dlt911Tab r={r} std={std} />}

          {tab === "ieee" && <IeeeMatch r={r} std={std} />}
          {tab === "peaks" && (
            <>
              <p className="muted small">Đặc tả mục 6.4. Ghép đỉnh/hố của lần đo với baseline và tính độ dịch tần.</p>
              <PeakTable pa={r.peaks} std={std} />
            </>
          )}

          {tab === "tb812" && (
            <>
              <h3>Theo dải DL/T 911 (tham khảo)</h3>
              <p className="muted small">
                {std.tb812.source}. {std.tb812.note} {std.tb812.data_size_note}.
              </p>
              <Tb812Table ranges={r.tb812Bands} std={std} />
              <h3>Theo vùng IEC 60076-18 (tham khảo)</h3>
              <p className="muted small">
                {std.iec_zones.source}. {std.iec_zones.note}. Rxy tính theo công thức DL/T 911 Phụ lục A, không áp ngưỡng.
              </p>
              <Tb812Table ranges={r.tb812Zones} std={std} showRxy />
            </>
          )}
        </section>
        </div>

        <aside className="detail-side card" aria-label="Căn cứ kết luận">
          <BandList
            r={r}
            std={std}
            shown={xRange}
            onShow={(range) => {
              if (range) setXRange(range);
              else wholeRange();
              setTab("compare");
            }}
          />
          {r.warnings.length > 0 && (
            <section>
              <h2>Cần lưu ý</h2>
              <Warnings items={r.warnings} />
            </section>
          )}
          <SetupCompare
            r={r}
            std={std}
            row={rr.row}
            byId={byId}
            onPick={(field, id) => onPick(rr.row.key, field, id)}
            onSetDate={(id, d) => onSetDates([[id, d]])}
            colors={colors}
          />
        </aside>
      </div>
    </div>
  );
}

/** Test configuration of baseline and test: what differs is shown, what is the same is folded; file and time can be changed. */
function SetupCompare({ r, std, row, byId, onPick, onSetDate, colors }: {
  r: PairResult;
  std: Standards;
  row: PairRow;
  byId: Map<string, Trace>;
  onPick: (field: "baselineId" | "testId", id: string) => void;
  onSetDate: (traceId: string, d: Date | null) => void;
  colors: TraceColors;
}) {
  const codes = new Set(r.warnings.map((w) => w.code));
  const cfg = (t: Trace) => (measurementConfig(t) === "open" ? "Hở mạch" : "Nối tắt");
  const fields = std.quality.pair.compare_fields as Record<string, string>;
  const KEYS: Record<string, (t: Trace) => string> = {
    measurement_type: cfg,
    shorted_terminal: (t) => t.setting.shortedTerminal,
    grounded_terminal: (t) => t.setting.groundedTerminal,
    ltc_position: (t) => t.setting.ltcPosition,
    detc_position: (t) => t.setting.detcPosition,
  };
  const rows: { label: string; get: (t: Trace) => string; differs: boolean }[] = [
    {
      label: "Đầu đỏ → đầu đen",
      get: (t) => `${t.setting.redLead || "–"} → ${t.setting.blackLead || "–"}`,
      differs: codes.has("reversed_leads") || codes.has("different_leads"),
    },
    ...Object.entries(fields).map(([attr, label]) => ({ label, get: KEYS[attr] ?? (() => ""), differs: codes.has(`diff_${attr}`) })),
  ];
  const picker = (field: "baselineId" | "testId", cur: Trace, other: Trace) => (
    <select aria-label={field === "baselineId" ? "File baseline" : "File lần đo"} value={cur.id} onChange={(e) => onPick(field, e.target.value)}>
      {row.candidates
        .filter((id) => id !== other.id && byId.has(id))
        .map((id) => {
          const t = byId.get(id)!;
          return (
            <option key={id} value={id}>
              {sessionLabel(dayKey(t.testDate))}: {t.sourceName}
            </option>
          );
        })}
    </select>
  );
  const head = (
    <thead>
      <tr>
        <td></td>
        {(["baseline", "test"] as const).map((side) => (
          <th key={side} scope="col">
            <span
              className={side === "baseline" ? "curve-key base" : "curve-key test"}
              style={{ borderTopColor: curveColor(r[side], side, colors) }}
              aria-hidden="true"
            />
            {side === "baseline" ? "Baseline" : "Lần đo"}
          </th>
        ))}
      </tr>
    </thead>
  );
  const table = (list: typeof rows, differs: boolean) => (
    <table className={differs ? "setup differs" : "setup"}>
      {head}
      <tbody>
        {list.map((x) => (
          <tr key={x.label}>
            <th scope="row">{x.label}</th>
            <td>{x.get(r.baseline) || "–"}</td>
            <td>{x.get(r.test) || "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  const differing = rows.filter((x) => x.differs);
  const same = rows.filter((x) => !x.differs);
  return (
    <section>
      <h2>Cấu hình đo</h2>
      <p className="muted small">
        Tên trong file gốc: {pairedName([[r.baseline, r.test]])}. Căn lưới {r.aligned.modeLabel}, {r.aligned.freq.length} điểm từ {fmtHz(r.aligned.fLo)} đến {fmtHz(r.aligned.fHi)}.
      </p>
      {differing.length > 0 && (
        <>
          <h3>Khác nhau giữa hai lần đo</h3>
          {table(differing, true)}
        </>
      )}
      {same.length > 0 && (
        <details>
          <summary>{same.length} mục giống nhau</summary>
          {table(same, false)}
        </details>
      )}
      <details>
        <summary>Đổi file, sửa thời điểm đo</summary>
        {([["Baseline", "baselineId", r.baseline, r.test], ["Lần đo", "testId", r.test, r.baseline]] as const).map(([name, field, t, other]) => (
          <div key={field} className="setup-file">
            <h3>{name}</h3>
            {picker(field, t, other)}
            <DateTimeInput t={t} onSet={(d) => onSetDate(t.id, d)} />
            {t.dateSource && <span className="muted small">Nguồn: {t.dateSource}</span>}
          </div>
        ))}
      </details>
    </section>
  );
}

/** One of a few choices, side by side. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** Height that leaves the plots within one screen, between limits where they stay readable; narrow: a phone. */
function usePlotSize() {
  const measure = () => ({ height: Math.round(Math.min(660, Math.max(440, window.innerHeight - 390))), narrow: window.innerWidth < 560 });
  const [size, setSize] = useState(measure);
  useEffect(() => {
    const update = () => setSize((old) => {
      const now = measure();
      return now.height === old.height && now.narrow === old.narrow ? old : now;
    });
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

/** Rxy of each band against its threshold; a band chosen here is what the plots zoom to. */
function BandList({ r, std, shown, onShow }: {
  r: PairResult;
  std: Standards;
  shown: [number, number] | null;
  onShow: (range: [number, number] | null) => void;
}) {
  const bands = Object.values(r.bands);
  const top = Math.max(4, ...bands.map((b) => b.threshold * 2));
  const share = (v: number) => `${Math.min(100, Math.max(0, (v / top) * 100))}%`;
  return (
    <section>
      <h2>Hệ số tương quan Rxy</h2>
      {bands.map((b) => {
        const lv = bandLevel(b.band, b.rxy, std);
        const on = shown?.[0] === b.f_min && shown?.[1] === b.f_max;
        return (
          <button
            key={b.band}
            type="button"
            className="band-row"
            aria-pressed={on}
            title={on ? "Xem lại toàn dải" : `Phóng giản đồ đến dải ${b.band}`}
            onClick={() => onShow(on ? null : [b.f_min, b.f_max])}
          >
            <strong>R{b.band}</strong>
            <span className="band-value">{fmtNum(b.rxy, std, 2)}</span>
            <span className={`badge v-${lv?.id ?? "none"}`}>{lv?.label ?? "Không tính được"}</span>
            <span className="band-note">
              {fmtHzShort(b.f_min)} – {fmtHzShort(b.f_max)}, bình thường ≥ {fmtNum(b.threshold, std, 1)}
            </span>
            <span className="band-meter" aria-hidden="true">
              <i style={{ width: share(b.rxy ?? 0), background: `var(--v-${lv?.id ?? "insufficient"})` }} />
              <b style={{ left: share(b.threshold) }} />
            </span>
          </button>
        );
      })}
      <p className="muted small">Vạch đứng là ngưỡng bình thường. Bấm một dải để phóng giản đồ đến dải đó.</p>
    </section>
  );
}

/** Verdict by Table A.1, the intermediate sums, and the colour key. */
function Dlt911Tab({ r, std }: { r: PairResult; std: Standards }) {
  const bands = Object.values(r.bands);
  const levels = levelConditions(std, (v) => fmtNum(v, std, 1));
  return (
    <>
      <section className={`statement lv-border-${r.classification.id}`}>
        <p className="statement-text">
          Kết luận theo Bảng A.1: <LevelBadge c={r.classification} />
        </p>
        <p className="muted small">
          Bảng A.1 được xét từ mức nặng đến mức nhẹ, mức đầu tiên thỏa điều kiện là kết luận. Màu của từng dải là mức mà riêng hệ số của
          dải đó chỉ ra. Căn cứ: {r.classification.source}.
        </p>
        {r.classification.note && <p className="note">{r.classification.note}</p>}
      </section>

      <h3>Mã màu và ý nghĩa</h3>
      <div className="table-wrap">
        <table className="grid level-key">
          <thead>
            <tr>
              <th>Mức</th>
              <th>Điều kiện</th>
              <th>
                Hành động gợi ý <InternalTag />
              </th>
              <th>Căn cứ</th>
            </tr>
          </thead>
          <tbody>
            {levels.map(({ level, text }) => (
              <tr key={level.id} className={level.id === r.classification.id ? "current" : ""}>
                <td>
                  <span className={`swatch v-${level.id}`} aria-hidden="true" />
                  <strong>{level.label}</strong>
                  <div className="muted small">{level.label_en}</div>
                  {level.id === r.classification.id && <div className="small strong">Kết quả phép đo này</div>}
                </td>
                <td className="small">
                  {text}
                  {level.note && level.id !== "insufficient" && <div className="muted">{level.note}</div>}
                </td>
                <td className="small">{std.actions.by_level[level.id] ?? ""}</td>
                <td className="muted small">
                  {level.in_standard ? "" : "Không thuộc DL/T 911. "}
                  {level.source}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Bảng tính trung gian (DL/T 911-2004, Phụ lục A)</h3>
      <p className="muted small">
        X = biên độ baseline (dB), Y = biên độ lần đo (dB) trên cùng tập tần số. X̄ = ΣX/N; Dx = Σ(X−X̄)²/N; Dy = Σ(Y−Ȳ)²/N; Cxy =
        Σ(X−X̄)(Y−Ȳ)/N; LRxy = Cxy/√(Dx·Dy); Rxy = 10 nếu 1−LRxy &lt; 10⁻¹⁰, ngược lại −log₁₀(1−LRxy).
      </p>
      <div className="table-wrap">
        <table className="grid mono">
          <thead>
            <tr>
              <th>Dải</th>
              <th>Điều kiện tần số</th>
              <th className="num">N</th>
              <th className="num">X̄ (dB)</th>
              <th className="num">Ȳ (dB)</th>
              <th className="num">Dx</th>
              <th className="num">Dy</th>
              <th className="num">Cxy</th>
              <th className="num">LRxy</th>
              <th className="num">Rxy</th>
              <th className="num">Ngưỡng</th>
              <th>Căn cứ</th>
            </tr>
          </thead>
          <tbody>
            {bands.map((b) => (
              <tr key={b.band}>
                <td>
                  <strong>{b.band}</strong>
                </td>
                <td className="nowrap">
                  {fmtHz(b.f_min)} {b.include_min ? "≤" : "<"} f {b.include_max ? "≤" : "<"} {fmtHz(b.f_max)}
                </td>
                <td className="num">{b.n}</td>
                <td className="num">{fmtNum(b.xMean, std, 4)}</td>
                <td className="num">{fmtNum(b.yMean, std, 4)}</td>
                <td className="num">{fmtNum(b.dx, std, 4)}</td>
                <td className="num">{fmtNum(b.dy, std, 4)}</td>
                <td className="num">{fmtNum(b.cxy, std, 4)}</td>
                <td className="num">{fmtNum(b.lrxy, std, 8)}</td>
                <td className={`num strong v-${bandLevel(b.band, b.rxy, std)?.id ?? "none"}`}>{fmtNum(b.rxy, std, 4)}</td>
                <td className="num">≥ {fmtNum(b.threshold, std, 1)}</td>
                <td className="muted small">{b.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {bands.some((b) => b.note) && (
        <Warnings items={bands.filter((b) => b.note).map((b) => ({ code: "band", severity: "warning", message: `${b.band}: ${b.note}`, source: b.source }))} />
      )}
    </>
  );
}
