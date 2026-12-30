import { useEffect, useMemo, useRef, useState } from "react";
import { checkTrace } from "../core/quality";
import { displayLabel, measurementIdOf, originalName, pairedName, UNKNOWN_DAY, type MeasurementId, type TransformerGroup } from "../core/pairing";
import type { Identity } from "../state/useWorkspace";
import { locate, PHASES, phaseLabel, type DeviceTree } from "../devices";
import type { Standards } from "../core/standards";
import type { Trace } from "../core/types";
import CsvMapping, { type PendingMapping } from "../components/CsvMapping";
import { DateTimeInput, fromLocalInput, onSessionDay, SessionDateEdit, USER_DATE } from "../components/DateTime";
import { Warnings } from "../components/common";
import type { CsvProfile } from "../core/parsers";
import { signatureOf } from "../core/parsers/genericCsv";
import { canPickFolder } from "../storage/saveFile";
import { dayKey, sessionLabel, setSessions, sideFiles, singleSide, type FileRole, type LoadError } from "../workspace";

interface Props {
  std: Standards;
  traces: Trace[];
  groups: TransformerGroup[];
  errors: LoadError[];
  busy: boolean;
  /** Frame each file was loaded in (sha256 -> baseline / test) */
  roles: Record<string, FileRole>;
  /**
   * Load files of one frame into one serial number: `groupKey`, or (none chosen) the serial number
   * most of the files carry, which then joins the device register. Resolves to the serial number the
   * files went to, null while it is not known (nothing read, or columns still to be mapped)
   */
  onFiles: (files: File[], groupKey?: string, role?: FileRole, merge?: boolean) => Promise<string | null>;
  onSaveGroup: (groupKey: string) => void;
  onSaveAll: () => void;
  onDeleteGroup: (groupKey: string) => void;
  /** Open saved group packages (.zip) */
  onRestore: (packages: File[]) => void;
  notice: string;
  onGroups: (g: TransformerGroup[]) => void;
  /** Set the measurement time of traces; null restores the time read from the file */
  onSetDate: (traceIds: string[], date: Date | null) => void;
  /** Several traces, each with its own time (null restores the file's) */
  onSetDates: (edits: [string, Date | null][]) => void;
  onRemove: (traceId: string) => void;
  onClear: () => void;
  onAnalyze: (groupKey: string) => void;
  onCompare: (groupKey: string) => void;
  /** Open the Bode plots and DL/T 911 analysis of one paired measurement */
  onPlot: (groupKey: string, rowKey: string) => void;
  /** Transformer shown (the one in work across the app) */
  activeKey: string | null;
  onSelect: (groupKey: string) => void;
  /** name and location of each transformer (from the device register) */
  identity: Record<string, Identity>;
  /** device register: where the files of each serial number belong */
  devices: DeviceTree;
  /** open the device register, to declare substations, equipment, phases and serial numbers */
  onDevices: () => void;
  pending: PendingMapping[];
  /** Resolves to the serial number of the new device made from the files, null when there is none */
  onMap: (profile: CsvProfile, item: PendingMapping) => Promise<string | null>;
  onSkipPending: (item: PendingMapping) => void;
  /** Change the transformer (serial number) of files; empty key restores the value read from the file */
  onSetTransformer: (sha256s: string[], key: string, fromGroup?: string) => void;
  /** Change what a trace is paired by; null restores the values read from the file */
  onSetMeasurement: (traceId: string, m: MeasurementId | null) => void;
}

/**
 * Files whose measurement time could not be read from the file or its name, and files whose
 * time was entered by hand: enter the time, or put the file in the baseline / test session.
 */
function MeasurementTimes({ g, list, onSetDate }: { g: TransformerGroup; list: Trace[]; onSetDate: (ids: string[], d: Date | null) => void }) {
  const [bulk, setBulk] = useState("");
  const undated = list.filter((t) => !t.testDate);
  const edited = list.filter((t) => t.testDate && t.dateSource === USER_DATE);
  if (!undated.length && !edited.length) return null;
  const known = g.sessions.filter((s) => s !== UNKNOWN_DAY);
  const bulkDate = fromLocalInput(bulk);
  const body = (
    <>
      {undated.length > 0 && (
        <p className="small">
          Không đọc được thời điểm đo từ nội dung file và tên file. Nhập thời điểm đo, hoặc đặt file vào kỳ baseline hay kỳ lần đo. File
          chưa có thời điểm đo không được chọn làm baseline hay lần đo.
        </p>
      )}
      <div className="table-wrap">
        <table className="grid small">
          <thead>
            <tr>
              <th>File</th>
              <th>Phép đo</th>
              <th>Thời điểm đo</th>
              <th>Đặt nhanh</th>
            </tr>
          </thead>
          <tbody>
            {[...undated, ...edited].map((t) => (
              <tr key={t.id}>
                <td className="file-name">{t.sourceName}</td>
                <td>
                  {t.index !== null ? `${t.index} ` : ""}
                  {displayLabel(t)}
                </td>
                <td className="nowrap">
                  <DateTimeInput t={t} onSet={(d) => onSetDate([t.id], d)} />
                  
                </td>
                <td>
                  <div className="row gap wrap">
                    {known.length > 0 && (
                      <button type="button" onClick={() => onSetDate([t.id], onSessionDay(g.baselineSession, t.testDate))}>
                        {known.length > 1 ? "Kỳ baseline" : "Cùng kỳ"} {sessionLabel(g.baselineSession)}
                      </button>
                    )}
                    {known.length > 1 && g.testSession !== g.baselineSession && (
                      <button type="button" onClick={() => onSetDate([t.id], onSessionDay(g.testSession, t.testDate))}>
                        Kỳ lần đo {sessionLabel(g.testSession)}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {undated.length > 1 && (
        <form
          className="row gap wrap times-bulk"
          onSubmit={(e) => {
            e.preventDefault();
            if (bulkDate) onSetDate(undated.map((t) => t.id), bulkDate);
          }}
        >
          <label>
            Cùng một thời điểm cho {undated.length} file chưa có{" "}
            <input type="datetime-local" value={bulk} onChange={(e) => setBulk(e.target.value)} />
          </label>
          <button type="submit" disabled={!bulkDate}>
            Áp dụng
          </button>
        </form>
      )}
    </>
  );
  // nothing left to fill in: hand-entered times stay reachable but out of the way
  if (!undated.length) {
    return (
      <details className="times">
        <summary>Thời điểm đo đã nhập tay ({edited.length} file)</summary>
        {body}
      </details>
    );
  }
  return (
    <div className="times note">
      <h3>{undated.length} file chưa xác định được thời điểm đo</h3>
      {body}
    </div>
  );
}

/** STT, label and open / short configuration of one trace, editable so it pairs with the right measurement. */
function MeasurementFields({ t, onSet }: { t: Trace; onSet: (m: MeasurementId | null) => void }) {
  const id = measurementIdOf(t);
  const short = id.shorted !== "";
  const set = (patch: Partial<MeasurementId>) => onSet({ ...id, ...patch });
  return (
    <div className="meas-edit">
      <input
        key={`i${id.index}`}
        className="stt-input"
        type="number"
        min={1}
        step={1}
        placeholder="STT"
        aria-label="STT"
        defaultValue={id.index ?? ""}
        onBlur={(e) => {
          const v = e.target.value.trim();
          const n = v ? Number(v) : null;
          if (n !== id.index && (n === null || (Number.isInteger(n) && n > 0))) set({ index: n });
        }}
      />
      <input
        key={`l${id.label}`}
        className="label-input"
        aria-label="Ký hiệu phép đo"
        defaultValue={id.label}
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== id.label) set({ label: v });
        }}
      />
      <select
        aria-label="Cấu hình"
        value={short ? "short" : "open"}
        onChange={(e) => set({ shorted: e.target.value === "short" ? t.measurementOriginal?.shorted || "short" : "" })}
      >
        <option value="open">Hở mạch</option>
        <option value="short">Nối tắt</option>
      </select>
      {short && (
        <input
          key={`s${id.shorted}`}
          className="label-input"
          placeholder="Đầu nối tắt"
          aria-label="Đầu nối tắt"
          defaultValue={id.shorted === "short" ? "" : id.shorted}
          onBlur={(e) => {
            const v = e.target.value.trim() || "short";
            if (v !== id.shorted) set({ shorted: v });
          }}
        />
      )}
      {t.measurementOriginal && (
        <button type="button" className="link" onClick={() => onSet(null)}>
          Khôi phục
        </button>
      )}
    </div>
  );
}

/** Number of a step, a tick once it is done */
function StepMark({ n, done }: { n: string; done: boolean }) {
  return (
    <span className={done ? "step done" : "step"} aria-hidden="true">
      {done ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      ) : (
        n
      )}
    </span>
  );
}

const ACCEPT = ".csv,.sfra,.frax,.xml,.txt,.dat";

const FRAME_TEXT: Record<FileRole, { step: string; title: string; hint: string; empty: string }> = {
  baseline: {
    step: "2",
    title: "File baseline (kỳ cơ sở)",
    hint: "Lần đo trước dùng làm chuẩn so sánh, thường là lần đo khi lắp đặt hoặc khi máy còn tốt.",
    empty: "Chưa có file baseline.",
  },
  test: {
    step: "3",
    title: "File lần đo cần đánh giá",
    hint: "Lần đo mới, được so với baseline theo DL/T 911-2004.",
    empty: "Chưa có file lần đo.",
  },
};

/** One date and time for files of a frame that carry none, so they join a session. */
function UndatedForm({ files, onSetDates }: { files: Trace[]; onSetDates: (edits: [string, Date | null][]) => void }) {
  const [value, setValue] = useState("");
  const d = fromLocalInput(value);
  return (
    <form
      className="frame-undated"
      onSubmit={(e) => {
        e.preventDefault();
        if (d) onSetDates(files.map((t) => [t.id, d]));
      }}
    >
      <span>
        {files.length} đường đo chưa có ngày đo (không đọc được trong file và tên file). Nhập ngày đo để đưa vào so sánh:
      </span>
      <span className="row gap wrap">
        <input type="datetime-local" aria-label="Ngày đo" value={value} onChange={(e) => setValue(e.target.value)} />
        <button type="submit" disabled={!d}>
          Áp dụng
        </button>
      </span>
    </form>
  );
}

/**
 * Loading frame for one side of the comparison: its own drop zone, then what it holds for the
 * transformer in view (day of the session, number of curves, files), with the session date editable.
 */
function LoadFrame(p: {
  role: FileRole;
  busy: boolean;
  group: TransformerGroup | null;
  traces: Trace[];
  roles: Record<string, FileRole>;
  /** files picked or dropped in this frame */
  onLoad: (files: File[]) => void;
  onRestore: (packages: File[]) => void;
  onSetDates: (edits: [string, Date | null][]) => void;
  onRemove: (traceId: string) => void;
  /** no device chosen: loading creates one from the files */
  fresh: boolean;
}) {
  const [drag, setDrag] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const text = FRAME_TEXT[p.role];
  const take = (list: FileList | null) => {
    if (!list) return;
    const files = Array.from(list).filter((f) => /\.(csv|sfra|frax|xml|txt|dat)$/i.test(f.name));
    // saved group packages hold both sides: they are opened as they were saved
    const packages = Array.from(list).filter((f) => /\.zip$/i.test(f.name));
    if (files.length) p.onLoad(files);
    if (packages.length) p.onRestore(packages);
  };
  const e = p.group ? sideFiles(p.group, p.traces, p.roles, p.role) : null;
  const has = e && (e.files.length > 0 || e.undated.length > 0);
  // said only when the files carry another serial number than the device they were put in
  const written = e
    ? [...new Set([...e.files, ...e.undated].map((t) => t.transformerKeyOriginal).filter(Boolean))]
    : [];
  return (
    <section className={`load-frame card ${p.role}`} aria-labelledby={`frame-${p.role}`}>
      <div className="frame-head">
        <StepMark n={text.step} done={!!e && e.files.length > 0 && !e.undated.length} />
        <h2 id={`frame-${p.role}`}>{text.title}</h2>
      </div>
      {!has && <p className="muted small">{text.hint}</p>}
      <div
        className={`dropzone${drag ? " drag" : ""}`}
        onDragOver={(ev) => {
          ev.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(ev) => {
          ev.preventDefault();
          setDrag(false);
          take(ev.dataTransfer.files);
        }}
      >
        <span className="muted small">Kéo thả file vào đây</span>
        <button className={has ? "" : "primary"} onClick={() => fileInput.current?.click()} disabled={p.busy}>
          Chọn file…
        </button>
        <button onClick={() => dirInput.current?.click()} disabled={p.busy}>
          Thư mục…
        </button>
        <input ref={fileInput} type="file" multiple accept={ACCEPT} hidden onChange={(ev) => take(ev.target.files)} />
        <input
          ref={dirInput}
          type="file"
          hidden
          // @ts-expect-error non-standard but supported by Chromium, Edge, Firefox
          webkitdirectory=""
          onChange={(ev) => take(ev.target.files)}
        />
      </div>
      {!has || !e ? (
        <p className="muted small frame-empty">
          {p.group || !p.fresh ? text.empty : "Thiết bị mới được tạo theo trạm, thiết bị, pha, số chế tạo ghi trong file nạp vào."}
        </p>
      ) : (
        <div className="frame-group">
          {e.files.length > 0 && (
            <div className="frame-facts">
              <span>
                Ngày đo <strong>{sessionLabel(e.session)}</strong>
              </span>
              <SessionDateEdit key={e.session} session={e.session} files={e.files} onSetDate={p.onSetDates} />
            </div>
          )}
          {written.length > 0 && <p className="muted small">Trong file ghi SCT {written.join(", ")}, đã gán vào thiết bị đang chọn.</p>}
          {e.undated.length > 0 && <UndatedForm files={e.undated} onSetDates={p.onSetDates} />}
          {e.files.length > 0 && (
            <details>
              <summary>{e.files.length} đường đo</summary>
              <ul className="frame-files">
                {e.files.map((t) => (
                  <li key={t.id}>
                    <span className="frame-file-label">
                      {t.index !== null ? `${t.index} ` : ""}
                      {displayLabel(t)}
                    </span>
                    <span className="file-name">{t.sourceName}</span>
                    <button type="button" className="link" onClick={() => p.onRemove(t.id)}>
                      Bỏ
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

/** How far a transformer is from a comparison: what each side holds and how many rows are paired */
function groupStatus(g: TransformerGroup) {
  const paired = g.rows.filter((r) => r.baselineId && r.testId && r.baselineId !== r.testId).length;
  const hasBase = g.rows.some((r) => r.baselineId);
  const hasTest = g.rows.some((r) => r.testId);
  const tone = paired && paired === g.rows.length ? "ok" : paired ? "part" : "none";
  const text = !hasBase ? "Thiếu baseline" : !hasTest ? "Thiếu lần đo" : `${paired}/${g.rows.length} cặp`;
  return { paired, hasBase, hasTest, tone, text };
}

const NEW_FROM_FILE = "__new__";

/**
 * The device the files go to, chosen in the register (substation, equipment, phase, serial number),
 * added here on the spot, or created from what the files say. Only its files are shown below.
 */
function TargetPicker(p: {
  tree: DeviceTree;
  groups: TransformerGroup[];
  target: string | null;
  fresh: boolean;
  onSelect: (key: string) => void;
  onFresh: () => void;
  /** open the device register to declare a device */
  onDevices: () => void;
}) {
  const loose = p.groups.filter((g) => !p.tree.units.some((u) => u.serial === g.key));
  const g = p.groups.find((x) => x.key === p.target);
  const s = g ? groupStatus(g) : null;
  const at = p.target ? locate(p.tree, p.target) : null;
  return (
    <section className="target-bar card" aria-labelledby="frame-target">
      <div className="frame-head">
        <StepMark n="1" done={!!p.target && !p.fresh} />
        <h2 id="frame-target">Thiết bị nhận file</h2>
      </div>
      <label>
        <span className="visually-hidden">Thiết bị nhận file</span>
        <select
          value={p.fresh ? NEW_FROM_FILE : (p.target ?? "")}
          onChange={(e) => (e.target.value === NEW_FROM_FILE ? p.onFresh() : p.onSelect(e.target.value))}
        >
          {!p.target && !p.fresh && <option value="">— chọn thiết bị —</option>}
          {p.tree.stations.map((st) => (
            <optgroup key={st.id} label={st.name}>
              {p.tree.equipment
                .filter((e) => e.stationId === st.id)
                .flatMap((e) =>
                  p.tree.units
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
          {loose.length > 0 && (
            <optgroup label="Chưa có trong cây thiết bị">
              {loose.map((x) => (
                <option key={x.key} value={x.key}>
                  SCT {x.key}
                </option>
              ))}
            </optgroup>
          )}
          <option value={NEW_FROM_FILE}>+ Thiết bị mới, lấy từ thông tin trong file</option>
        </select>
      </label>
      {p.fresh ? (
        <p className="target-path">Các file nạp lần tới tạo một thiết bị mới theo trạm, tên thiết bị, pha và số chế tạo ghi trong file.</p>
      ) : (
        p.target && (
          <p className="target-path">
            {at ? `${at.station.name} › ${at.equipment.name} › ${phaseLabel(at.unit.phase)} › SCT ${p.target}` : `SCT ${p.target}`}
            <span className={`target-state ${s?.tone ?? "none"}`}>{s ? s.text : "Chưa có file"}</span>
          </p>
        )
      )}
      <p className="muted small">Mọi file nạp ở bước 2 và bước 3 vào đúng thiết bị này, không theo số chế tạo, pha ghi trong file.</p>
      <button type="button" className="link" onClick={p.onDevices}>
        Khai báo thiết bị, pha
      </button>
    </section>
  );
}

/** "Name, location" of a transformer, the name left out when it is only the serial number */
const identityLine = (key: string, id?: Identity) => {
  const name = id?.name && id.name !== key ? id.name : "";
  const place = id?.place || (name ? "chưa ghi vị trí" : "Chưa ghi vị trí");
  return [name, place].filter(Boolean).join(", ");
};

type Problem = "missing-base" | "missing-test" | "same" | "quality" | null;

export default function ImportView(p: Props) {
  const byId = useMemo(() => new Map(p.traces.map((t) => [t.id, t])), [p.traces]);
  // "new from the files": the next load creates its device; any choice of device ends it
  const [fresh, setFresh] = useState(false);
  // the serial number chosen may have no file yet (declared in the device register), or files just
  // loaded whose group is built one render later: no other device takes its place
  const declared = !!p.activeKey && (p.devices.units.some((u) => u.serial === p.activeKey) || p.traces.some((t) => t.transformerKey === p.activeKey));
  const g = fresh ? null : (p.groups.find((x) => x.key === p.activeKey) ?? (declared ? null : (p.groups[0] ?? null)));
  const target = fresh ? null : (g?.key ?? (declared ? p.activeKey : null));
  const [editing, setEditing] = useState<Set<string>>(new Set());
  const [onlyProblems, setOnlyProblems] = useState(false);
  const openInput = useRef<HTMLInputElement>(null);
  // the transformer shown is remembered by name, so it stays in view when the list order changes
  useEffect(() => {
    if (g && p.activeKey !== g.key) p.onSelect(g.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g?.key, p.activeKey]);
  // the files loaded "as a new device" made one and selected it
  const lastActive = useRef(p.activeKey);
  useEffect(() => {
    if (fresh && p.activeKey && p.activeKey !== lastActive.current) setFresh(false);
    lastActive.current = p.activeKey;
  }, [p.activeKey, fresh]);
  // ... or joined the device already in work, which leaves activeKey as it was
  const endFresh = (loaded: Promise<string | null>) => void loaded.then((key) => key && setFresh(false));

  const frame = (role: FileRole) => (
    <LoadFrame
      fresh={fresh || !target}
      role={role}
      busy={p.busy}
      group={g}
      traces={p.traces}
      roles={p.roles}
      onLoad={(files) => endFresh(p.onFiles(files, target ?? undefined, role, true))}
      onRestore={p.onRestore}
      onSetDates={p.onSetDates}
      onRemove={p.onRemove}
    />
  );
  const updateGroup = (next: TransformerGroup) => p.onGroups(p.groups.map((x) => (x.key === next.key ? next : x)));

  const list = g ? p.traces.filter((t) => t.transformerKey === g.key) : [];
  const status = g ? groupStatus(g) : null;
  const side = g ? singleSide(g) : null;
  // both frames used, but their files carry the same day: sessions are told apart by day only
  const sameDay =
    !!g && !!side && list.some((t) => p.roles[t.sha256] === "baseline") && list.some((t) => p.roles[t.sha256] === "test");

  const rows = (g?.rows ?? []).map((r) => {
    const base = r.baselineId ? byId.get(r.baselineId) : undefined;
    const test = r.testId ? byId.get(r.testId) : undefined;
    const warns = [
      ...(base ? checkTrace(base, p.std).map((w) => ({ ...w, message: `Baseline: ${w.message}` })) : []),
      ...(test ? checkTrace(test, p.std).map((w) => ({ ...w, message: `Lần đo: ${w.message}` })) : []),
    ].filter((w) => w.severity === "warning");
    const problem: Problem = !base ? "missing-base" : !test ? "missing-test" : base.id === test.id ? "same" : warns.length ? "quality" : null;
    return { r, base, test, warns, problem };
  });
  const problems = rows.filter((x) => x.problem).length;
  // with one side missing every row is a problem: the filter would show the same table
  const filtering = onlyProblems && problems > 0 && problems < rows.length;
  const shown = filtering ? rows.filter((x) => x.problem) : rows;

  // the day of each side is in the table head; a file of another day still shows its own
  const twoSessions = !!g && g.baselineSession !== g.testSession;

  const toggleEdit = (key: string) =>
    setEditing((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  return (
    <div className="view import-view">
      <header className="view-head split">
        <div>
          <h1>Nhập dữ liệu</h1>
          <p className="lede">
            File được đọc ngay trong trình duyệt, không tải lên máy chủ. Đọc được FRA Data v2.0 (.csv), Doble SFRA (.sfra), Megger FRAX
            (.frax, .csv) và CSV khác (ánh xạ cột một lần).
          </p>
        </div>
        <div className="row gap wrap">
          <button onClick={() => openInput.current?.click()} disabled={p.busy}>
            Mở nhóm đã lưu (.zip)…
          </button>
          {p.groups.length > 1 && (
            <button onClick={p.onSaveAll} disabled={p.busy}>
              {canPickFolder() ? "Lưu tất cả nhóm vào thư mục…" : "Lưu tất cả nhóm (.zip)"}
            </button>
          )}
          <input
            ref={openInput}
            type="file"
            multiple
            accept=".zip"
            hidden
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length) p.onRestore(files);
              e.target.value = "";
            }}
          />
        </div>
      </header>
      {p.notice && (
        <p className="notice" role="status">
          {p.notice}
        </p>
      )}

      <div className="load-frames">
        <TargetPicker
          tree={p.devices}
          groups={p.groups}
          target={target}
          fresh={fresh || !target}
          onSelect={(k) => {
            setFresh(false);
            p.onSelect(k);
          }}
          onFresh={() => setFresh(true)}
          onDevices={p.onDevices}
        />
        {frame("baseline")}
        {frame("test")}
      </div>
      {p.busy && <p className="muted">Đang xử lý…</p>}

      {p.pending.length > 0 && (
        <div className="view">
          <h2>Cần ánh xạ cột ({p.pending.length} file)</h2>
          <p className="muted">
            Không nhận dạng chắc chắn các cột của file CSV dưới đây (đặc tả mục 4.2). Chọn cột và đơn vị, đặt tên hồ sơ hãng; hồ sơ được lưu và tự áp
            dụng cho các file cùng dòng tiêu đề lần sau.
          </p>
          <CsvMapping
            key={p.pending[0].sha256}
            item={p.pending[0]}
            sameHeaderCount={p.pending.filter((x) => signatureOf(x.sniff.headers) === signatureOf(p.pending[0].sniff.headers)).length}
            onSubmit={(profile) => endFresh(p.onMap(profile, p.pending[0]))}
            onCancel={() => p.onSkipPending(p.pending[0])}
          />
        </div>
      )}

      {p.errors.length > 0 && (
        <div className="panel error">
          <h3>Không đọc được {p.errors.length} file</h3>
          <ul>
            {p.errors.map((e, i) => (
              <li key={i}>
                <code>{e.file}</code>: {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="pair-frame card" aria-labelledby="frame-pairs">
        <div className="frame-head">
          <StepMark n="4" done={!!status && status.tone === "ok" && !problems} />
          <h2 id="frame-pairs">Kiểm tra cặp đo{g ? `: máy ${g.key}` : ""}</h2>
          {status && status.hasBase && status.hasTest && (
            <span className={`pair-summary ${status.tone}`}>
              {status.paired}/{g!.rows.length} cặp ghép đủ
            </span>
          )}
          {problems > 0 && problems < rows.length && (
            <div className="seg" role="radiogroup" aria-label="Lọc cặp đo">
              <button type="button" role="radio" aria-checked={!filtering} className={filtering ? "" : "on"} onClick={() => setOnlyProblems(false)}>
                Tất cả ({rows.length})
              </button>
              <button type="button" role="radio" aria-checked={filtering} className={filtering ? "on" : ""} onClick={() => setOnlyProblems(true)}>
                Cần xem ({problems})
              </button>
            </div>
          )}
        </div>
        <p className="muted small">
          {g && status
            ? `${identityLine(g.key, p.identity[g.key])}. File baseline được ghép với file lần đo theo STT và ký hiệu phép đo.`
            : `${target ? `Chưa có file cho số chế tạo ${target}. ` : ""}Nạp file ở bước 2 và bước 3, các cặp đo sẽ hiện ở đây để kiểm tra trước khi tính.`}
        </p>

        {g && (
          <>
            {g.sessions.length > 2 && (
              <div className="group-fields">
                <div className="group-field">
                  <label className="field">
                    <span>Baseline (kỳ cơ sở)</span>
                    <select value={g.baselineSession} onChange={(e) => updateGroup(setSessions(g, p.traces, e.target.value, g.testSession))}>
                      {g.sessions.map((s) => (
                        <option key={s} value={s}>
                          {sessionLabel(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="group-field">
                  <label className="field">
                    <span>Lần đo cần đánh giá</span>
                    <select value={g.testSession} onChange={(e) => updateGroup(setSessions(g, p.traces, g.baselineSession, e.target.value))}>
                      {g.sessions.map((s) => (
                        <option key={s} value={s}>
                          {sessionLabel(s)}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p className="muted small">Máy có {g.sessions.length} kỳ đo: chọn hai kỳ cần so.</p>
              </div>
            )}

            {sameDay && (
              <p className="note">
                File ở bước 2 và bước 3 cùng ngày đo {sessionLabel(g.testSession)}. App phân kỳ đo theo ngày, nên cần sửa ngày đo của một bên (nút Sửa ngày
                ở bước 2 hoặc bước 3).
              </p>
            )}
            {!sameDay && side && (
              <div className="note">
                <p>
                  {side === "test"
                    ? `Máy ${g.key} mới có lần đo ${sessionLabel(g.testSession)}, chưa có baseline. Nạp file của kỳ trước (cùng số chế tạo) ở bước 2.`
                    : `Máy ${g.key} mới có baseline ${sessionLabel(g.testSession)}. Nạp file lần đo cần đánh giá ở bước 3.`}
                </p>
                <ul>
                  {p.groups.length > 1 && <li>File kỳ kia ghi số chế tạo khác: đổi hoặc gộp số chế tạo trong mục Công cụ của máy này bên dưới.</li>}
                  {g.rows.some((r) => r.candidates.length > 1) && (
                    <li>Một phép đo có nhiều file cùng ngày: app dùng file mới nhất. File thuộc kỳ khác thì sửa ngày đo trong danh sách file bên dưới.</li>
                  )}
                  <li>
                    Chưa có baseline vẫn có thể{" "}
                    <button className="link" onClick={() => p.onCompare(g.key)}>
                      so sánh tham khảo giữa các pha
                    </button>
                    .
                  </li>
                </ul>
              </div>
            )}

            {/* files without a date that were not loaded through a frame are dated here */}
            <MeasurementTimes g={g} list={list.filter((t) => t.testDate || !p.roles[t.sha256])} onSetDate={p.onSetDate} />

            <div className="table-wrap">
              <table className="grid pair-table">
                <thead>
                  <tr>
                    <th className="num">STT</th>
                    <th>Phép đo</th>
                    <th>Baseline{twoSessions ? ` ${sessionLabel(g.baselineSession)}` : ""}</th>
                    <th>Lần đo{twoSessions ? ` ${sessionLabel(g.testSession)}` : ""}</th>
                    <th>Trạng thái</th>
                    <th>
                      <span className="visually-hidden">Thao tác</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ r, base, test, warns, problem }) => {
                    const open = editing.has(r.key);
                    const pick = (field: "baselineId" | "testId", id: string) => {
                      if (id && !r.candidates.includes(id)) {
                        // a file of another measurement: give it this row's STT, label and configuration
                        const ref = r.candidates.map((c) => byId.get(c)).find(Boolean);
                        if (ref) p.onSetMeasurement(id, measurementIdOf(ref));
                        return;
                      }
                      updateGroup({ ...g, rows: g.rows.map((x) => (x.key === r.key ? { ...x, [field]: id || null } : x)) });
                    };
                    const sel = (field: "baselineId" | "testId", cur?: Trace) => {
                      const session = field === "baselineId" ? g.baselineSession : g.testSession;
                      const others = list.filter((t) => dayKey(t.testDate) === session && !r.candidates.includes(t.id));
                      return (
                        <select
                          aria-label={field === "baselineId" ? "File baseline" : "File lần đo"}
                          value={cur?.id ?? ""}
                          onChange={(e) => pick(field, e.target.value)}
                        >
                          <option value="">— không có —</option>
                          {/* files just removed are skipped until the groups are rebuilt */}
                          {r.candidates
                            .filter((id) => byId.has(id))
                            .map((id) => {
                              const t = byId.get(id)!;
                              return (
                                <option key={id} value={id}>
                                  {sessionLabel(dayKey(t.testDate))}: {t.sourceName}
                                </option>
                              );
                            })}
                          {others.length > 0 && (
                            <optgroup label="Gán file khác của kỳ này vào phép đo này">
                              {others.map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.index !== null ? `${t.index} ` : ""}
                                  {displayLabel(t)}: {t.sourceName}
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      );
                    };
                    const cell = (t: Trace | undefined, session: string) =>
                      t ? (
                        <>
                          {!(twoSessions && dayKey(t.testDate) === session) && <span className="pair-date">{sessionLabel(dayKey(t.testDate))}</span>}
                          <span className="file-name" title={t.sourceName}>
                            {t.sourceName}
                          </span>
                        </>
                      ) : (
                        <span className="muted">—</span>
                      );
                    const inFiles = base && test ? pairedName([[base, test]]) : base || test ? originalName((base || test)!) : r.label;
                    const edited = r.candidates.some((id) => byId.get(id)?.measurementOriginal);
                    return (
                      <tr key={r.key} className={[problem && problem !== "quality" ? "miss" : "", open ? "open" : ""].join(" ").trim()}>
                        <td className="num">{r.index ?? "–"}</td>
                        <td className="pair-name">
                          <strong>{r.label}</strong>
                          {inFiles !== r.label && <div className="muted small">Trong file: {inFiles}</div>}
                          {edited && <div className="muted small">Đã sửa phép đo</div>}
                        </td>
                        <td className="pair-file" data-side="Baseline">
                          {open ? sel("baselineId", base) : cell(base, g.baselineSession)}
                        </td>
                        <td className="pair-file" data-side="Lần đo">
                          {open ? sel("testId", test) : cell(test, g.testSession)}
                        </td>
                        <td className="pair-state">
                          {problem === "missing-base" && <span className="state changed">Thiếu baseline</span>}
                          {problem === "missing-test" && <span className="state changed">Thiếu lần đo</span>}
                          {problem === "same" && <span className="state changed">Trùng một file</span>}
                          {(problem === null || problem === "quality") && <span className="state unchanged">Đủ cặp</span>}
                          {warns.length > 0 && (
                            <details>
                              <summary>{warns.length} cảnh báo</summary>
                              <Warnings items={warns} compact />
                            </details>
                          )}
                        </td>
                        <td className="pair-actions">
                          <button type="button" className="link" aria-expanded={open} onClick={() => toggleEdit(r.key)}>
                            {open ? "Xong" : "Đổi file"}
                          </button>
                          {base && test && base.id !== test.id && (
                            <button type="button" className="link" onClick={() => p.onPlot(g.key, r.key)}>
                              Vẽ giản đồ
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="pair-foot">
              <button className="primary" disabled={!status?.paired} onClick={() => p.onAnalyze(g.key)}>
                Tính và xem kết quả ({status?.paired ?? 0} cặp)
              </button>
              {status && status.paired > 0 && status.paired < g.rows.length && (
                <span className="muted small">
                  {g.rows.length - status.paired} phép đo thiếu cặp không được tính:{" "}
                  {rows
                    .filter((x) => x.problem && x.problem !== "quality")
                    .map((x) => `${x.r.index ?? ""} ${x.r.label}`.trim())
                    .join(", ")}
                  .
                </span>
              )}
            </div>

            <details className="group-tools">
              <summary>Công cụ của thiết bị: lưu nhóm, xóa dữ liệu đo, danh sách file ({list.length})</summary>
              <div className="group-tools-body">
                <div className="group-tools-row">
                  <p className="muted small">Tên trạm, thiết bị, pha và số chế tạo sửa ở trang Thiết bị.</p>
                  <div className="row gap wrap push-end">
                    <button onClick={() => p.onSaveGroup(g.key)} disabled={p.busy}>
                      Lưu nhóm (.zip)
                    </button>
                    <button className="danger" onClick={() => p.onDeleteGroup(g.key)} disabled={p.busy}>
                      Xóa dữ liệu đo
                    </button>
                  </div>
                </div>
                <p className="muted small">
                  Lưu nhóm tạo một file .zip gồm file đo gốc và các chỉnh sửa (ngày đo, phép đo, số chế tạo, kỳ đã chọn); mở lại bằng nút Mở nhóm đã lưu ở
                  đầu trang hoặc kéo thả vào khung nạp.
                </p>
                <h3>Danh sách file ({list.length})</h3>
                <p className="muted small">Sửa ngày đo, STT, ký hiệu, cấu hình của từng file để ghép đúng cặp; chuyển file nạp nhầm sang thiết bị khác ở cột Thiết bị.</p>
                <div className="table-wrap">
                  <table className="grid small">
                    <thead>
                      <tr>
                        <th>File</th>
                        <th>Định dạng</th>
                        <th>Đường đo</th>
                        <th>Ngày đo</th>
                        <th>Thiết bị</th>
                        <th>Phép đo (STT, ký hiệu, cấu hình)</th>
                        <th>Đầu đo</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((t) => (
                        <tr key={t.id}>
                          <td className="cell-file">
                            <code>{t.sourceName}</code>
                            {t.parseNotes.length > 0 && <div className="muted small">{t.parseNotes.join(" ")}</div>}
                          </td>
                          <td className="nowrap">{t.formatLabel}</td>
                          <td>{t.traceName}</td>
                          <td>
                            <DateTimeInput t={t} onSet={(d) => p.onSetDate([t.id], d)} />
                            <div className="muted small">Nguồn: {t.dateSource || "chưa có"}</div>
                          </td>
                          <td>
                            <select
                              aria-label="Chuyển file sang thiết bị"
                              value={t.transformerKey}
                              onChange={(e) => p.onSetTransformer([t.sha256], e.target.value)}
                            >
                              {p.devices.units.map((u) => {
                                const at = locate(p.devices, u.serial);
                                return (
                                  <option key={u.serial} value={u.serial}>
                                    {at ? `${at.equipment.name}, ${phaseLabel(u.phase)}, ` : ""}SCT {u.serial}
                                  </option>
                                );
                              })}
                              {!p.devices.units.some((u) => u.serial === t.transformerKey) && <option value={t.transformerKey}>SCT {t.transformerKey}</option>}
                            </select>
                          </td>
                          <td>
                            <MeasurementFields t={t} onSet={(m) => p.onSetMeasurement(t.id, m)} />
                          </td>
                          <td className="nowrap">
                            {t.setting.redLead || "–"} → {t.setting.blackLead || "–"}
                          </td>
                          <td>
                            <button className="link" onClick={() => p.onRemove(t.id)}>
                              Bỏ
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          </>
        )}
      </section>

      <datalist id="tx-keys">
        {p.groups.map((x) => (
          <option key={x.key} value={x.key} />
        ))}
      </datalist>

      {p.traces.length > 0 && (
        <p>
          <button className="link danger" onClick={p.onClear}>
            Xóa toàn bộ dữ liệu đã nạp
          </button>
        </p>
      )}
    </div>
  );
}
