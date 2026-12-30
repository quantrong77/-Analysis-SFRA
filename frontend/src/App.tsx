import { useEffect, useState } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import DetailView from "./views/DetailView";
import ImportView from "./views/ImportView";
import DevicesView from "./views/DevicesView";
import { PHASES, phaseLabel } from "./devices";
import ResultsView from "./views/ResultsView";
import ReportView from "./views/ReportView";
import StandardsView from "./views/StandardsView";
import TrainingView from "./views/TrainingView";
import HelpView from "./views/HelpView";
import TrendView from "./views/TrendView";
import CompareView from "./views/CompareView";
import { sessionLabel } from "./workspace";
import Nameplate from "./components/Nameplate";
import { BrandMark, ICONS, RailIcon } from "./components/Icons";
import { LevelBadge } from "./components/common";
import { useDataActions } from "./state/useDataActions";
import { useWorkspace } from "./state/useWorkspace";

type View = "overview" | "import" | "results" | "detail" | "trend" | "compare" | "report" | "training" | "standards" | "help" | "about";

const RAIL_KEY = "sfra.rail";

interface NavItem {
  id: View;
  label: string;
}

/** Sidebar: learning apart from the work on real measurements, each part under its own heading */
const NAV_GROUPS: { id: string; label: string; items: NavItem[] }[] = [
  { id: "learn", label: "Huấn luyện", items: [{ id: "training", label: "Huấn luyện SFRA" }] },
  {
    id: "test",
    label: "Thí nghiệm",
    items: [
      { id: "overview", label: "Thiết bị" },
      { id: "import", label: "Nhập dữ liệu" },
      { id: "results", label: "Kết quả kỳ đo" },
    ],
  },
];

/** Tabs of the results screen */
const RESULT_TABS: (NavItem & { short: string })[] = [
  { id: "results", label: "Tổng hợp", short: "Tổng hợp" },
  { id: "detail", label: "Chi tiết phép đo", short: "Chi tiết" },
  { id: "trend", label: "Xu hướng", short: "Xu hướng" },
  { id: "compare", label: "So sánh tham khảo", short: "So sánh" },
  { id: "report", label: "Báo cáo", short: "Báo cáo" },
];
const RESULT_VIEWS = new Set<View>(RESULT_TABS.map((t) => t.id));

/** Icon buttons at the right of the header, in this order */
const TOOLS: NavItem[] = [
  { id: "help", label: "Hướng dẫn sử dụng" },
  { id: "about", label: "Giới thiệu" },
  { id: "standards", label: "Cấu hình" },
];

const NAV: NavItem[] = [...NAV_GROUPS.flatMap((g) => g.items), ...TOOLS];
const navOf = (v: View): View => (RESULT_VIEWS.has(v) ? "results" : v);

export default function App() {
  const data = useWorkspace();
  const act = useDataActions(data);
  const {
    std, ws, setGroups, errors, notice, pending, busy, ready, activeGroup, setActiveGroup, rowKey, setRowKey, mode, traces, live, group, results, worst,
    traceCount, currentRow, info, identity,
  } = data;
  const { storage, editsError, storeError, setStoreError, unsaved } = data.files;
  const [view, setView] = useState<View>("overview");
  // navigation rail shown or folded away; remembered in this browser
  const [railOpen, setRailOpen] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) !== "closed";
    } catch {
      return true;
    }
  });
  const toggleRail = () =>
    setRailOpen((open) => {
      try {
        localStorage.setItem(RAIL_KEY, open ? "closed" : "open");
      } catch {
        /* private window: the choice lasts for this page only */
      }
      return !open;
    });

  // a new screen or measurement starts at the top
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view, rowKey]);

  if (!std || !ready) {
    return <div className="boot">{errors.length && !std ? `Lỗi nạp bộ quy tắc: ${errors[0].message}` : "Đang nạp dữ liệu…"}</div>;
  }

  const needsResults = (v: View) => v === "results" || v === "detail" || v === "report";
  const disabled = (v: View) => (needsResults(v) && !results.some((r) => r.result)) || ((v === "trend" || v === "compare") && !live.length);

  const plateViews: View[] = ["results", "detail", "trend", "compare", "report"];
  const showPlate = Boolean(group && info && plateViews.includes(view));

  const viewLabel = RESULT_VIEWS.has(view)
    ? `Kết quả kỳ đo › ${RESULT_TABS.find((t) => t.id === view)?.label ?? ""}`
    : (NAV.find((n) => n.id === view)?.label ?? "");
  return (
    <div className={railOpen ? "shell" : "shell rail-hidden"}>
      <aside className="rail" id="rail" hidden={!railOpen}>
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
                  disabled={n.id === "results" ? !live.length : disabled(n.id)}
                  onClick={() => setView(n.id === "results" && disabled("results") ? "trend" : n.id)}
                >
                  {ICONS[n.id]}
                  <span>{n.label}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        {ws.devices.units.length > 0 && (
          <label className="rail-tx">
            <span>Thiết bị</span>
            <select value={activeGroup ?? group?.key ?? ""} onChange={(e) => setActiveGroup(e.target.value)}>
              {ws.devices.stations.map((st) => (
                <optgroup key={st.id} label={st.name}>
                  {ws.devices.equipment
                    .filter((e) => e.stationId === st.id)
                    .flatMap((e) =>
                      ws.devices.units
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
          <div>Bộ quy tắc {std.versionTag}</div>
        </div>
      </aside>

      <div className="content">
        {/* stays at the top while the page scrolls: menu toggle, current screen, transformer in work */}
        <header className="topbar">
          <div className="topbar-inner">
            <button
              type="button"
              className="rail-toggle"
              aria-controls="rail"
              aria-expanded={railOpen}
              title={railOpen ? "Ẩn menu" : "Hiện menu"}
              onClick={toggleRail}
            >
              <RailIcon open={railOpen} />
              <span className="visually-hidden">{railOpen ? "Ẩn menu" : "Hiện menu"}</span>
            </button>
            {!railOpen && (
              <span className="topbar-brand">
                <BrandMark />
                <span>SFRA Analyzer</span>
              </span>
            )}
            <span className="topbar-view">{viewLabel}</span>
            {group && (
              <span className="topbar-context">
                <span className="topbar-tx">
                  Máy {info?.name && info.name !== group.key ? `${info.name} (${group.key})` : group.key}
                </span>
                {group.sessions.length > 1 && (
                  <span className="topbar-sessions">
                    {sessionLabel(group.baselineSession)} → {sessionLabel(group.testSession)}
                  </span>
                )}
                {worst[group.key] && <LevelBadge c={worst[group.key]} />}
              </span>
            )}
            <nav className="topbar-tools" aria-label="Trợ giúp và cấu hình">
              {TOOLS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={view === t.id ? "tool-btn on" : "tool-btn"}
                  aria-label={t.label}
                  aria-current={view === t.id ? "page" : undefined}
                  data-tip={t.label}
                  onClick={() => setView(t.id)}
                >
                  {ICONS[t.id]}
                </button>
              ))}
            </nav>
          </div>
        </header>
        <main className="main">
          {(editsError || storeError || unsaved.count > 0) && (
            <section className="panel error storage-error" role="alert">
              {editsError && <p>{editsError}</p>}
              {unsaved.count > 0 && (
                <p>
                  Không lưu được {unsaved.count} file đo vào trình duyệt: {unsaved.reason}. Các file này vẫn dùng được bây giờ nhưng sẽ mất khi tải lại trang;
                  Sao lưu (.zip) ở mục Thiết bị để giữ lại.
                </p>
              )}
              {storeError && <p>{storeError}</p>}
              <div className="row gap wrap">
                {(editsError || unsaved.count > 0) && (
                  <button
                    onClick={act.retrySave}
                  >
                    Thử lưu lại
                  </button>
                )}
                {storeError && <button onClick={() => setStoreError("")}>Đóng</button>}
              </div>
            </section>
          )}
          {/* a new screen starts without the error of the previous one */}
          <ErrorBoundary key={view} onHome={() => setView("overview")}>
          {showPlate && group && info && (
            <Nameplate
              group={group}
              name={info.name}
              place={info.substation}
              manufacturer={info.manufacturer}
              year={info.year}
              worst={worst[group.key] ?? null}
              mode={mode}
              onMode={act.setMode}
              onSessions={act.chooseSessions}
            />
          )}
          {RESULT_VIEWS.has(view) && !group && activeGroup && (
            <section className="panel empty">
              <h2>Thiết bị SCT {activeGroup} chưa có dữ liệu đo</h2>
              <p>Nạp file baseline và file lần đo cho thiết bị này để xem kết quả kỳ đo, chi tiết, xu hướng, so sánh và báo cáo.</p>
              <button className="primary" onClick={() => setView("import")}>
                Nhập dữ liệu
              </button>
            </section>
          )}
          {RESULT_VIEWS.has(view) && group && (
            <div className="tabs result-tabs" role="tablist" aria-label="Kết quả kỳ đo">
              {RESULT_TABS.map((t) => (
                <button
                  key={t.id}
                  role="tab"
                  aria-selected={view === t.id}
                  className={view === t.id ? "tab on" : "tab"}
                  disabled={disabled(t.id)}
                  title={t.label}
                  onClick={() => setView(t.id)}
                >
                  {ICONS[t.id]}
                  <span>{t.short}</span>
                </button>
              ))}
            </div>
          )}
          {view === "overview" && (
            <DevicesView
              std={std}
              tree={ws.devices}
              onTree={act.setDevices}
              onRenameSerial={act.renameSerial}
              onDelete={(ref, label) => void act.deleteNode(ref, label)}
              active={activeGroup ?? group?.key ?? null}
              onSelect={setActiveGroup}
              groups={live}
              traces={traces}
              worst={worst}
              traceCount={traceCount}
              mode={mode}
              storage={storage}
              busy={busy}
              errors={errors}
              onImport={(k) => {
                if (k) setActiveGroup(k);
                setView("import");
              }}
              onOpen={(k) => {
                setActiveGroup(k);
                setView("results");
              }}
              onTrend={(k) => {
                setActiveGroup(k);
                setView("trend");
              }}
              onBackup={act.onBackup}
              onRestore={act.onRestore}
            />
          )}
          {view === "import" && (
            <ImportView
              std={std}
              traces={traces}
              groups={live}
              roles={ws.fileRoles}
              errors={errors}
              busy={busy}
              onFiles={act.onFiles}
              onGroups={setGroups}
              onSetDate={(ids, d) => act.setDates(ids.map((id) => [id, d]))}
              onSetDates={act.setDates}
              onRemove={act.onRemove}
              onClear={act.onClear}
              pending={pending}
              onMap={act.onMap}
              onSkipPending={act.skipPending}
              onSetMeasurement={act.setMeasurement}
              onSetTransformer={act.setTransformer}
              onAnalyze={(k) => {
                setActiveGroup(k);
                setView("results");
              }}
              onCompare={(k) => {
                setActiveGroup(k);
                setView("compare");
              }}
              onSaveGroup={act.onSaveGroup}
              onSaveAll={act.onSaveAll}
              onDeleteGroup={act.onDeleteGroup}
              onRestore={act.onRestore}
              notice={notice}
              onPlot={(k, row) => {
                setActiveGroup(k);
                setRowKey(row);
                setView("detail");
              }}
              activeKey={activeGroup}
              identity={identity}
              devices={ws.devices}
              onDevices={() => setView("overview")}
              onSelect={setActiveGroup}
            />
          )}
          {view === "results" && group && (
            <ResultsView
              std={std}
              group={group}
              results={results}
              onOpen={(k) => {
                setRowKey(k);
                setView("detail");
              }}
              onCompare={() => setView("compare")}
            />
          )}
          {view === "detail" && group && currentRow && (
            <DetailView
              std={std}
              group={group}
              results={results}
              rowKey={currentRow}
              traces={traces}
              onSelect={setRowKey}
              onSetDates={act.setDates}
              colors={ws.traceColors}
              onColor={act.setTraceColor}
              onPick={act.pickFile}
            />
          )}
          {view === "trend" && group && (
            <TrendView std={std} group={group} traces={traces} mode={mode} />
          )}
          {view === "compare" && group && <CompareView std={std} group={group} traces={traces} mode={mode} colors={ws.traceColors} onColor={act.setTraceColor} />}
          {view === "report" && group && info && (
            <ReportView
              std={std}
              group={group}
              results={results}
              info={info}
              onInfo={act.setInfo}
              onReset={act.resetInfo}
              colors={ws.traceColors}
            />
          )}
          {(view === "help" || view === "about") && <HelpView key={view} std={std} initial={view === "help" ? "guide" : "about"} />}
          {view === "training" && <TrainingView std={std} mode={mode} profiles={ws.profiles} />}
          {view === "standards" && (
            <StandardsView
              std={std}
              profiles={ws.profiles}
              onDeleteProfile={act.deleteProfile}
              onSaveRules={act.saveRules}
              onResetRules={act.resetRules}
            />
          )}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
