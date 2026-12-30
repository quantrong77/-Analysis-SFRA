/** Navigation rail: screens, device in work, state of the browser storage. */
import { PHASES, phaseLabel } from "../devices";
import { NAV_GROUPS, navOf, type View } from "../navigation";
import type { Workspace } from "../state/useWorkspace";
import { BrandMark, ICONS } from "./Icons";

interface Props {
  data: Workspace;
  open: boolean;
  view: View;
  onView: (v: View) => void;
  disabled: (v: View) => boolean;
}

export default function Rail({ data, open, view, onView, disabled }: Props) {
  const { devices } = data.ws;
  const { storage } = data.files;
  return (
    <aside className="rail" id="rail" hidden={!open}>
      <div className="brand">
        <BrandMark />
        <div>
          <div className="brand-name">SFRA Analyzer</div>
          <div className="brand-sub">Biến dạng cuộn dây MBA</div>
        </div>
      </div>
      <nav className="nav-list" aria-label="Chức năng">
        {NAV_GROUPS.map((g) => (
          <div key={g.id} className="nav-group" role="group" aria-labelledby={`nav-h-${g.id}`}>
            <div className="nav-head" id={`nav-h-${g.id}`}>
              {g.label}
            </div>
            {g.items.map((n) => (
              <button
                key={n.id}
                className={navOf(view) === n.id ? "nav-item on" : "nav-item"}
                aria-current={navOf(view) === n.id ? "page" : undefined}
                disabled={n.id === "results" ? !data.live.length : disabled(n.id)}
                onClick={() => onView(n.id === "results" && disabled("results") ? "trend" : n.id)}
              >
                {ICONS[n.id]}
                <span>{n.label}</span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      {devices.units.length > 0 && (
        <label className="rail-tx">
          <span>Thiết bị</span>
          <select value={data.activeGroup ?? data.group?.key ?? ""} onChange={(e) => data.setActiveGroup(e.target.value)}>
            {devices.stations.map((st) => (
              <optgroup key={st.id} label={st.name}>
                {devices.equipment
                  .filter((e) => e.stationId === st.id)
                  .flatMap((e) =>
                    devices.units
                      .filter((u) => u.equipmentId === e.id)
                      .sort((a, b) => PHASES.indexOf(a.phase) - PHASES.indexOf(b.phase))
                      .map((u) => (
                        <option key={u.serial} value={u.serial}>
                          {e.name}, {phaseLabel(u.phase)}, SCT {u.serial}
                        </option>
                      )),
                  )}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <div className="rail-foot">
        <span className={storage.ok ? "dot ok" : "dot off"} aria-hidden />
        {storage.ok ? `${storage.fileCount} file đo lưu trong trình duyệt` : "Chưa lưu được vào trình duyệt"}
        <div>Bộ quy tắc {data.std?.versionTag}</div>
      </div>
    </aside>
  );
}
