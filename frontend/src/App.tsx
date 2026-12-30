import { useEffect, useState } from "react";
import ErrorBoundary from "./components/ErrorBoundary";
import DetailView from "./views/DetailView";
import ImportView from "./views/ImportView";
import DevicesView from "./views/DevicesView";
import ResultsView from "./views/ResultsView";
import ReportView from "./views/ReportView";
import StandardsView from "./views/StandardsView";
import TrainingView from "./views/TrainingView";
import HelpView from "./views/HelpView";
import TrendView from "./views/TrendView";
import CompareView from "./views/CompareView";
import Nameplate from "./components/Nameplate";
import Rail from "./components/Rail";
import ResultTabs from "./components/ResultTabs";
import StorageAlert from "./components/StorageAlert";
import Topbar from "./components/Topbar";
import { needsResults, RESULT_VIEWS, type View } from "./navigation";
import { useDataActions } from "./state/useDataActions";
import { useView } from "./state/useView";
import { useWorkspace } from "./state/useWorkspace";

const RAIL_KEY = "sfra.rail";

export default function App() {
  const data = useWorkspace();
  const act = useDataActions(data);
  const {
    std, ws, setGroups, errors, notice, pending, busy, ready, activeGroup, setActiveGroup, rowKey, setRowKey, mode, traces, live, group, results, worst,
    traceCount, currentRow, info, identity,
  } = data;
  const { view, setView, replaceView } = useView();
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

  // the address of a results screen opened in a browser without any device: nothing to show there
  const noDevice = ready && RESULT_VIEWS.has(view) && !activeGroup && !traces.length;
  useEffect(() => {
    if (noDevice) replaceView("overview");
  }, [noDevice, replaceView]);

  if (!std || !ready) {
    return <div className="boot">{errors.length && !std ? `Lỗi nạp bộ quy tắc: ${errors[0].message}` : "Đang nạp dữ liệu…"}</div>;
  }

  const disabled = (v: View) => (needsResults(v) && !results.some((r) => r.result)) || ((v === "trend" || v === "compare") && !live.length);

  return (
    <div className={railOpen ? "shell" : "shell rail-hidden"}>
      <Rail data={data} open={railOpen} view={view} onView={setView} disabled={disabled} />

      <div className="content">
        <Topbar data={data} railOpen={railOpen} onRail={toggleRail} view={view} onView={setView} />
        <main className="main">
          <StorageAlert files={data.files} onRetry={act.retrySave} />
          {/* a new screen starts without the error of the previous one */}
          <ErrorBoundary key={view} onHome={() => setView("overview")}>
          {RESULT_VIEWS.has(view) && group && <ResultTabs view={view} onView={setView} disabled={disabled} />}
          {RESULT_VIEWS.has(view) && group && info && (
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
              storage={data.files.storage}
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
