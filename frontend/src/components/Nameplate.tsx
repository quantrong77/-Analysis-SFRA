import type { Classification } from "../core/dlt911";
import type { TransformerGroup } from "../core/pairing";
import type { GridMode } from "../core/resample";
import { MODE_OPTIONS } from "../views/ResultsView";
import { sessionLabel } from "../workspace";

interface Props {
  group: TransformerGroup;
  name: string;
  /** substation / location, as corrected by the user */
  place: string;
  manufacturer: string;
  year: string;
  worst: Classification | null;
  mode: GridMode;
  onMode: (m: GridMode) => void;
  onSessions: (baseline: string, test: string) => void;
}

/**
 * Context header of every transformer view: identity, the two sessions compared, the grid mode
 * and the overall verdict, on one line so the results below start high on the screen.
 */
export default function Nameplate({ group, name, place, manufacturer, year, worst, mode, onMode, onSessions }: Props) {
  const single = group.sessions.length < 2;
  const facts = [
    `SCT ${group.serialNumber || group.key}`,
    place || group.locations.join(", ") || "chưa ghi vị trí",
    ...[manufacturer, year].filter(Boolean),
  ];
  return (
    <section className="plate" aria-label="Máy biến áp đang xem">
      <div className="plate-id">
        <span className="plate-name">{name || group.key}</span>
        <span className="muted small">{facts.join(", ")}</span>
      </div>
      <label className="plate-cell">
        <span className="plate-k">Baseline</span>
        <select className="plate-select" value={group.baselineSession} onChange={(e) => onSessions(e.target.value, group.testSession)}>
          {group.sessions.map((s) => (
            <option key={s} value={s}>
              {sessionLabel(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="plate-cell">
        <span className="plate-k">Lần đo</span>
        <select className="plate-select" value={group.testSession} disabled={single} onChange={(e) => onSessions(group.baselineSession, e.target.value)}>
          {group.sessions.map((s) => (
            <option key={s} value={s}>
              {sessionLabel(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="plate-cell">
        <span className="plate-k">Căn lưới tần số</span>
        <select className="plate-select" value={mode} onChange={(e) => onMode(e.target.value as GridMode)}>
          {MODE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <div className="plate-verdict">
        <span className="plate-k">Đánh giá chung</span>
        <span className={`plate-v v-${worst?.id ?? "none"}`}>{worst ? worst.label : single ? "Một kỳ đo, chưa so sánh" : "Chưa có cặp"}</span>
      </div>
    </section>
  );
}
