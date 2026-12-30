import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { transformerConclusion } from "./core/rules";
import { NeedsMappingError, parseFile, type CsvProfile } from "./core/parsers";
import ErrorBoundary from "./components/ErrorBoundary";
import type { PendingMapping } from "./components/CsvMapping";
import { NO_SERIAL } from "./core/parsers/common";
import { signatureOf } from "./core/parsers/genericCsv";
import { measurementIdOf, sameMeasurementId, withMeasurementId, type TransformerGroup } from "./core/pairing";
import type { GridMode } from "./core/resample";
import { loadStandards, sha256Hex, validateStandards, type Standards } from "./core/standards";
import { classify } from "./core/dlt911";
import type { Classification } from "./core/dlt911";
import type { Trace } from "./core/types";
import DetailView from "./views/DetailView";
import ImportView from "./views/ImportView";
import DevicesView from "./views/DevicesView";
import { locate, phaseOfUnit, PHASES, phaseLabel, register, removeNode, serialsUnder, stationName, unitName, type DeviceTree, type NodeRef } from "./devices";
import ResultsView from "./views/ResultsView";
import ReportView from "./views/ReportView";
import StandardsView from "./views/StandardsView";
import TrainingView from "./views/TrainingView";
import HelpView from "./views/HelpView";
import TrendView from "./views/TrendView";
import CompareView from "./views/CompareView";
import { defaultInfo, type ReportInfo } from "./report/info";
import { makeBackup, mergeWorkspace, readBackup, workspaceFor, workspaceWithout } from "./storage/backup";
import { canPickFolder, fileSafe, saveBlob, saveToFolder } from "./storage/saveFile";
import { emptyWorkspace, requestPersistence, SfraStore, storageReason, type StoredFile, type WorkspaceState } from "./storage/db";
import { applyRoles, computeResults, newDeviceKey, placeSingle, regroup, sessionLabel, setSessions, type FileRole, type LoadError } from "./workspace";
import Nameplate from "./components/Nameplate";
import { BrandMark, ICONS, RailIcon } from "./components/Icons";
import { LevelBadge } from "./components/common";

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

/** Exercise a ruleset on fixed values so an edited YAML that cannot run is rejected before use. */
function probeStandards(s: Standards) {
  for (const v of [[0.3, 2, 2], [0.8, 2, 2], [1.5, 2, 2], [2.5, 1.5, 1], [2.5, 1.5, 0.3]]) {
    const c = classify({ LF: v[0], MF: v[1], HF: v[2] }, s);
    if (!(c.id in s.actions.by_level)) throw new Error(`Thiếu hành động cho mức "${c.id}"`);
  }
}

/** Name and location of a transformer as shown everywhere, and whether the user corrected them */
export interface Identity {
  name: string;
  place: string;
}

export interface StorageStatus {
  ok: boolean;
  message: string;
  fileCount: number;
}

function download(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/** Outcome of loading files into a device; `made` when it was taken from what the files say */
const loadNotice = (key: string, count: number, made: ReturnType<typeof newDeviceKey> | null) =>
  made?.exists
    ? `Số chế tạo ${key} đã có trong cây thiết bị: đã nạp ${count} file vào thiết bị này, không tạo thiết bị mới.`
    : made?.unnamed
      ? `File không ghi số chế tạo: đã tạo thiết bị mới ${key} với ${count} file. Sửa số chế tạo ở mục Thiết bị.`
      : `Đã nạp ${count} file vào số chế tạo ${key}.`;

export default function App() {
  const [std, setStd] = useState<Standards | null>(null);
  const [parsed, setParsed] = useState<Trace[]>([]);
  const [ws, setWs] = useState<WorkspaceState>(emptyWorkspace());
  const [groups, setGroups] = useState<TransformerGroup[]>([]);
  const [errors, setErrors] = useState<LoadError[]>([]);
  // outcome of the last save / import / delete, shown on the import screen
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState<PendingMapping[]>([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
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
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [rowKey, setRowKey] = useState<string | null>(null);
  const [storage, setStorage] = useState<StorageStatus>({ ok: false, message: "Đang mở bộ nhớ trình duyệt…", fileCount: 0 });
  const store = useRef<SfraStore | null>(null);
  // what the browser storage refused: the edits (until a later save works) and the last deletion or backup
  const [editsError, setEditsError] = useState("");
  const [storeError, setStoreError] = useState("");
  // files in use but not stored, by sha256: kept until they are stored or removed, and part of every backup.
  // The ref is what running actions read; the state shows it.
  const unsavedFiles = useRef(new Map<string, StoredFile>());
  const [unsaved, setUnsaved] = useState({ count: 0, reason: "" });
  const saveSeq = useRef(0);

  /** Number of files stored, as the browser storage has it */
  const refreshCount = useCallback(async () => {
    const fileCount = await store.current?.countFiles().catch(() => undefined);
    if (fileCount !== undefined) setStorage((s) => ({ ...s, fileCount }));
  }, []);

  /** Store files; those the browser refuses stay in unsavedFiles, which the user is told */
  const putFiles = useCallback(
    async (files: StoredFile[]) => {
      if (!store.current || !files.length) return;
      try {
        await store.current.putFiles(files);
        for (const f of files) unsavedFiles.current.delete(f.sha256);
        setUnsaved((u) => ({ ...u, count: unsavedFiles.current.size }));
      } catch (e) {
        for (const f of files) unsavedFiles.current.set(f.sha256, f);
        setUnsaved({ count: unsavedFiles.current.size, reason: storageReason(e) });
      }
      await refreshCount();
    },
    [refreshCount],
  );

  /** Every measurement file in use: the stored ones and those the browser refused to store */
  const allFiles = useCallback(async (): Promise<StoredFile[]> => {
    const files = (await store.current?.listFiles()) ?? [];
    const known = new Set(files.map((f) => f.sha256));
    return [...files, ...[...unsavedFiles.current.values()].filter((f) => !known.has(f.sha256))];
  }, []);

  /** Delete stored files; false when the browser refused: nothing was deleted, so the screen must keep them */
  const deleteFiles = useCallback(async (shas: Iterable<string>): Promise<boolean> => {
    try {
      await store.current?.deleteFiles(shas);
      for (const sha of shas) unsavedFiles.current.delete(sha);
      setUnsaved((u) => ({ ...u, count: unsavedFiles.current.size }));
      setStoreError("");
      await refreshCount();
      return true;
    } catch (e) {
      setStoreError(`Không xóa được file đo khỏi trình duyệt: ${storageReason(e)}. Dữ liệu được giữ nguyên.`);
      return false;
    }
  }, [refreshCount]);
  const mode = ws.mode;

  const parseStored = useCallback(async (files: StoredFile[], s: Standards, profiles: CsvProfile[]) => {
    const out: Trace[] = [];
    const errs: LoadError[] = [];
    const maps: PendingMapping[] = [];
    for (const f of files) {
      try {
        out.push(...(await parseFile(f.bytes, f.name, s, profiles)));
      } catch (e) {
        if (e instanceof NeedsMappingError) maps.push({ filename: f.name, sha256: f.sha256, bytes: f.bytes, sniff: e.sniff });
        else errs.push({ file: f.name, message: (e as Error).message });
      }
    }
    return { out, errs, maps };
  }, []);

  // start-up: stored workspace, rules (custom if saved), then stored files
  useEffect(() => {
    (async () => {
      let s: Standards;
      try {
        s = await loadStandards();
      } catch (e) {
        setErrors([{ file: "standards.yaml", message: String(e) }]);
        return;
      }
      try {
        const st = await SfraStore.open();
        store.current = st;
        const [files, w] = await Promise.all([st.listFiles(), st.loadWorkspace()]);
        const startErrs: LoadError[] = [];
        if (w.customRules) {
          const v = await validateStandards(w.customRules, probeStandards);
          if (v.std) s = v.std;
          else startErrs.push({ file: "Bộ quy tắc tùy chỉnh", message: `Không dùng được, quay về bộ quy tắc mặc định: ${v.problems.join("; ")}` });
        }
        setStd(s);
        const { out, errs, maps } = await parseStored(files, s, w.profiles);
        errs.unshift(...startErrs);
        setParsed(out);
        setPending(maps);
        setWs(w);
        setErrors(errs);
        const persisted = await requestPersistence();
        setStorage({
          ok: true, fileCount: files.length,
          message: persisted ? "Dữ liệu lưu trong trình duyệt (đã yêu cầu lưu lâu dài)." : "Dữ liệu lưu trong trình duyệt.",
        });
      } catch (e) {
        setStd(s);
        setStorage({ ok: false, fileCount: 0, message: `Không dùng được bộ nhớ trình duyệt (${(e as Error).message}). Dữ liệu chỉ giữ đến khi tải lại trang.` });
      }
      setReady(true);
    })();
  }, [parseStored]);

  // a new screen or measurement starts at the top
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [view, rowKey]);

  // persist workspace edits
  useEffect(() => {
    if (!ready || !store.current) return;
    const seq = ++saveSeq.current;
    // only the latest save tells whether the edits on screen are stored
    store.current.saveWorkspace(ws).then(
      () => seq === saveSeq.current && setEditsError(""),
      (e) => seq === saveSeq.current && setEditsError(`Chưa lưu được các chỉnh sửa vào trình duyệt: ${storageReason(e)}. Các chỉnh sửa sẽ mất nếu tải lại hoặc đóng trang.`),
    );
  }, [ws, ready]);

  const traces = useMemo(() => {
    const hidden = new Set(ws.hidden);
    return parsed
      .filter((t) => !hidden.has(t.id))
      .map((t) => (ws.dateEdits[t.id] ? { ...t, testDate: new Date(ws.dateEdits[t.id]), dateSource: "Người dùng nhập" } : t))
      .map((t) => (ws.measurementEdits[t.id] ? withMeasurementId(t, ws.measurementEdits[t.id]) : t))
      .map((t) => {
        const key = ws.txEdits[t.sha256];
        // an edited serial number replaces the one read from the file everywhere (grouping, nameplate, report)
        return key ? { ...t, transformerKey: key, serialNumber: key.startsWith(NO_SERIAL) ? "" : key, transformerKeyOriginal: t.transformerKey } : t;
      });
  }, [parsed, ws.hidden, ws.dateEdits, ws.txEdits, ws.measurementEdits]);

  // files just loaded through the baseline or test frame: their day becomes that session (applyRoles);
  // files still without a date wait here until one is entered
  const freshRoles = useRef(new Map<string, FileRole>());
  const [roleTick, setRoleTick] = useState(0);

  // regroup when traces change; first time, seed with the stored session choices
  useEffect(() => {
    const fresh = new Map(freshRoles.current);
    const roles = ws.fileRoles;
    setGroups((prev) => {
      const seed: TransformerGroup[] = prev.length
        ? prev
        : Object.entries(ws.sessions).map(([key, s]) => ({ key, serialNumber: "", locations: [], sessions: [], rows: [], ...s }));
      const groups = regroup(traces, seed);
      const placed = fresh.size ? groups.map((g) => applyRoles(g, traces, roles, fresh)) : groups;
      return placed.map((g) => placeSingle(g, traces, roles));
    });
    for (const sha of fresh.keys()) {
      const of = traces.filter((t) => t.sha256 === sha);
      if (of.length && of.every((t) => t.testDate)) freshRoles.current.delete(sha);
    }
    // ws.sessions is only a seed; later choices flow from groups into ws below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [traces, roleTick]);

  // keep the stored session choices in sync with the groups
  useEffect(() => {
    if (!ready) return;
    const sessions = Object.fromEntries(groups.map((g) => [g.key, { baselineSession: g.baselineSession, testSession: g.testSession }]));
    if (JSON.stringify(sessions) !== JSON.stringify(ws.sessions)) setWs((w) => ({ ...w, sessions }));
  }, [groups, ready, ws.sessions]);

  const addStoredFiles = useCallback(
    async (files: StoredFile[]) => {
      // errors, carrying the traces read and the files waiting for a column mapping so a caller can act on them
      if (!std) return Object.assign([] as LoadError[], { traces: [] as Trace[], waiting: [] as string[] });
      const known = new Set(parsed.map((t) => t.sha256));
      const fresh = files.filter((f) => !known.has(f.sha256));
      const { out, errs, maps } = await parseStored(fresh, std, ws.profiles);
      setPending((prev) => [...prev.filter((x) => !maps.some((m) => m.sha256 === x.sha256)), ...maps]);
      const okSha = new Set(out.map((t) => t.sha256));
      // a file loaded again because it could not be stored is already read, but still has to be stored
      await putFiles(files.filter((f) => okSha.has(f.sha256) || unsavedFiles.current.has(f.sha256)));
      setParsed((prev) => [...prev, ...out]);
      return Object.assign(errs, { traces: out, waiting: maps.map((m) => m.sha256) });
    },
    [std, parsed, parseStored, putFiles, ws.profiles],
  );

  /** Serial number already in the register or carried by files loaded */
  const taken = useCallback((key: string) => ws.devices.units.some((u) => u.serial === key) || traces.some((t) => t.transformerKey === key), [ws.devices, traces]);

  // the user mapped the columns of a CSV: save the profile, read every pending file with the same header
  const onMap = useCallback(
    async (profile: CsvProfile, item: PendingMapping): Promise<string | null> => {
      if (!std) return null;
      const same = pending.filter(
        (x) => x === item || (signatureOf(x.sniff.headers) === profile.signature && x.sniff.delimiter === profile.delimiter),
      );
      const stored: StoredFile[] = [];
      const out: Trace[] = [];
      const errs: LoadError[] = [];
      for (const x of same) {
        try {
          out.push(...(await parseFile(x.bytes, x.filename, std, [], profile)));
          stored.push({ sha256: out[out.length - 1].sha256, name: x.filename, bytes: x.bytes, size: x.bytes.length, addedAt: new Date().toISOString() });
        } catch (e) {
          errs.push({ file: x.filename, message: (e as Error).message });
        }
      }
      await putFiles(stored);
      // files loaded into a chosen device already have it in txEdits (onFiles); those of a new device get
      // it now, together with the files of that device whose columns are still to be mapped
      const own = new Set(pending.filter((x) => x.newDevice).map((x) => x.sha256));
      const mine = out.filter((t) => own.has(t.sha256));
      const made = mine.length ? newDeviceKey(mine, taken) : null;
      setWs((w) => {
        const tx = { ...w.txEdits };
        if (made) for (const s of own) tx[s] = made.key;
        // same as in the file: no edit
        for (const t of out) if (tx[t.sha256] === t.transformerKey) delete tx[t.sha256];
        return { ...w, txEdits: tx, profiles: [...w.profiles, profile] };
      });
      setParsed((prev) => [...prev, ...out.filter((t) => !prev.some((q) => q.id === t.id))]);
      setPending((prev) => prev.filter((x) => !same.includes(x)).map((x) => (made ? { ...x, newDevice: false } : x)));
      if (made) {
        setActiveGroup(made.key);
        setNotice(loadNotice(made.key, mine.length, made));
      }
      setErrors(errs);
      return made?.key ?? null;
    },
    [std, pending, taken, putFiles],
  );

  /** Read files; with `groupKey` they all go to that transformer group (a new one or an existing one). */
  const onFiles = useCallback(
    async (files: File[], groupKey?: string, role?: FileRole, merge = false): Promise<string | null> => {
      setBusy(true);
      const stored: StoredFile[] = [];
      for (const f of files) {
        const bytes = new Uint8Array(await f.arrayBuffer());
        stored.push({ sha256: await sha256Hex(bytes), name: f.name, bytes, size: bytes.length, addedAt: new Date().toISOString() });
      }
      if (role) {
        // remembered per file (shown in its frame after a reload) and applied to the sessions once parsed
        for (const f of stored) freshRoles.current.set(f.sha256, role);
        setWs((w) => ({ ...w, fileRoles: { ...w.fileRoles, ...Object.fromEntries(stored.map((f) => [f.sha256, role])) } }));
        setRoleTick((n) => n + 1);
      }
      const result = await addStoredFiles(stored);
      setErrors(result);
      // the serial number read from each file (files loaded before keep the one they were read with)
      const read = new Map<string, string>();
      const first = new Map<string, Trace>();
      for (const t of [...result.traces, ...parsed]) if (!first.has(t.sha256)) first.set(t.sha256, t);
      for (const [s, t] of first) read.set(s, t.transformerKey);
      const shas = stored.map((f) => f.sha256).filter((s) => read.has(s));
      // one load, one transformer: the given one, or the serial number most of these files carry
      const made = !groupKey?.trim() && merge && shas.length ? newDeviceKey(shas.map((s) => first.get(s)!), taken) : null;
      const key = groupKey?.trim() || made?.key || null;
      if (key) {
        const target = key;
        // files whose columns are still to be mapped go to the same transformer once they are read; so do
        // those loaded just before for the new device, when its serial number was not known yet
        const waiting = [...result.waiting, ...(made ? pending.filter((x) => x.newDevice).map((x) => x.sha256) : [])];
        if (made) setPending((prev) => prev.map((x) => (x.newDevice ? { ...x, newDevice: false } : x)));
        const moved = shas.filter((s) => read.get(s) !== target);
        setWs((w) => {
          const tx = { ...w.txEdits };
          for (const s of shas) {
            if (read.get(s) === target) delete tx[s];
            else tx[s] = target;
          }
          for (const s of waiting) tx[s] = target;
          return { ...w, txEdits: tx };
        });
        setActiveGroup(target);
        // files without a serial number are what makes an unnamed device: only the others are pointed out
        const foreign = made?.unnamed ? moved.filter((s) => first.get(s)!.serialNumber.trim()) : moved;
        const others = [...new Set(foreign.map((s) => read.get(s)!))];
        setNotice(
          [
            shas.length > 0 && loadNotice(target, shas.length, made),
            foreign.length > 0 && `${foreign.length} file ghi số chế tạo khác (${others.join(", ")}), đã gán vào thiết bị này.`,
            waiting.length > 0 && `${waiting.length} file cần ánh xạ cột sẽ vào số chế tạo ${target} sau khi ánh xạ.`,
          ]
            .filter(Boolean)
            .join(" "),
        );
      } else if (merge && result.waiting.length) {
        const waiting = new Set(result.waiting);
        setPending((prev) => prev.map((x) => (waiting.has(x.sha256) ? { ...x, newDevice: true } : x)));
      }
      setBusy(false);
      return key;
    },
    [addStoredFiles, parsed, pending, taken],
  );

  const onRemove = useCallback(
    async (id: string) => {
      const sha = id.split("#")[0];
      const sameFile = parsed.filter((t) => t.sha256 === sha && !ws.hidden.includes(t.id));
      if (sameFile.length <= 1) {
        if (!(await deleteFiles([sha]))) return;
        setParsed((p) => p.filter((t) => t.sha256 !== sha));
        setWs((w) => ({ ...w, hidden: w.hidden.filter((h) => !h.startsWith(`${sha}#`)) }));
      } else {
        setWs((w) => ({ ...w, hidden: [...w.hidden, id] }));
      }
    },
    [parsed, ws.hidden, deleteFiles],
  );

  const onClear = useCallback(async () => {
    if (!window.confirm("Xóa toàn bộ file đo và chỉnh sửa đã lưu trong trình duyệt này? Cây thiết bị (trạm, thiết bị, pha, số chế tạo) được giữ lại.")) return;
    try {
      await store.current?.clear();
      unsavedFiles.current.clear();
      setUnsaved({ count: 0, reason: "" });
      setStoreError("");
    } catch (e) {
      setStoreError(`Không xóa được dữ liệu trong trình duyệt: ${storageReason(e)}. Dữ liệu được giữ nguyên.`);
      return;
    }
    setParsed([]);
    setPending([]);
    setGroups([]);
    setWs((w) => ({ ...emptyWorkspace(), devices: w.devices }));
    setErrors([]);
    setRowKey(null);
    setStorage((s) => ({ ...s, fileCount: 0 }));
  }, []);

  const onBackup = useCallback(async () => {
    if (!store.current || !std) return;
    let blob: Blob;
    try {
      blob = await makeBackup(await allFiles(), ws, std.versionTag);
      setStoreError("");
    } catch (e) {
      setStoreError(`Không tạo được file sao lưu: ${storageReason(e)}.`);
      return;
    }
    const d = new Date();
    download(blob, `SFRA_saoluu_${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.zip`);
  }, [allFiles, ws, std]);

  const onRestore = useCallback(
    async (packages: File[]) => {
      setBusy(true);
      const errs: LoadError[] = [];
      let fileCount = 0;
      let opened = 0;
      for (const file of packages) {
        try {
          const { files, workspace } = await readBackup(file);
          errs.push(...(await addStoredFiles(files)));
          setWs((w) => mergeWorkspace(w, workspace));
          fileCount += files.length;
          opened++;
        } catch (e) {
          errs.push({ file: file.name, message: (e as Error).message });
        }
      }
      setGroups([]); // regroup with the restored session choices
      setErrors(errs);
      setNotice(opened ? `Đã nhập ${opened} gói dữ liệu, ${fileCount} file đo.` : "");
      setBusy(false);
    },
    [addStoredFiles],
  );

  const filesOfGroup = useCallback(
    (key: string) => new Set(traces.filter((t) => t.transformerKey === key).map((t) => t.sha256)),
    [traces],
  );

  /** One package (.zip) with the files and edits of some groups, in the backup format, so it can be imported again. */
  const groupPackage = useCallback(
    async (keys: string[]) => {
      if (!store.current || !std) throw new Error("Bộ nhớ trình duyệt chưa sẵn sàng");
      const shas = new Set(keys.flatMap((k) => [...filesOfGroup(k)]));
      const files = (await allFiles()).filter((f) => shas.has(f.sha256));
      return makeBackup(files, workspaceFor(ws, keys, shas), std.versionTag, keys);
    },
    [allFiles, filesOfGroup, ws, std],
  );

  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const onSaveGroup = useCallback(
    async (key: string) => {
      setBusy(true);
      try {
        const name = `SFRA_${fileSafe(key)}_${today()}.zip`;
        if (await saveBlob(await groupPackage([key]), name)) setNotice(`Đã lưu nhóm ${key} vào ${name}.`);
      } catch (e) {
        setErrors([{ file: key, message: `Không lưu được: ${(e as Error).message}` }]);
      }
      setBusy(false);
    },
    [groupPackage],
  );

  /** Every group: one package per group in a folder the user picks, or one package of all groups. */
  const onSaveAll = useCallback(async () => {
    const keys = groups.map((g) => g.key);
    if (!keys.length) return;
    setBusy(true);
    try {
      if (canPickFolder()) {
        const dir = await saveToFolder(keys.map((k) => ({ name: `SFRA_${fileSafe(k)}_${today()}.zip`, blob: () => groupPackage([k]) })));
        if (dir) setNotice(`Đã lưu ${keys.length} nhóm vào thư mục ${dir}, mỗi nhóm một file .zip.`);
      } else {
        const name = `SFRA_tat_ca_nhom_${today()}.zip`;
        if (await saveBlob(await groupPackage(keys), name)) setNotice(`Đã lưu ${keys.length} nhóm vào ${name}.`);
      }
    } catch (e) {
      setErrors([{ file: "Lưu tất cả nhóm", message: `Không lưu được: ${(e as Error).message}` }]);
    }
    setBusy(false);
  }, [groups, groupPackage]);

  const onDeleteGroup = useCallback(
    async (key: string) => {
      const shas = filesOfGroup(key);
      if (!window.confirm(`Xóa nhóm ${key} cùng ${shas.size} file đo và các chỉnh sửa của nhóm khỏi trình duyệt này? Nên lưu nhóm trước khi xóa.`)) return;
      if (!(await deleteFiles(shas))) return;
      setParsed((prev) => prev.filter((t) => !shas.has(t.sha256)));
      setWs((w) => workspaceWithout(w, [key], shas));
      // still in the register: it stays chosen, so files loaded next do not go to another device
      if (activeGroup === key && !ws.devices.units.some((u) => u.serial === key)) setActiveGroup(null);
      setNotice(`Đã xóa nhóm ${key}.`);
    },
    [filesOfGroup, activeGroup, ws.devices, deleteFiles],
  );

  /** Measurement times entered by the user, per trace; null restores the time read from the file. */
  const setDates = useCallback(
    (edits: [string, Date | null][]) =>
      setWs((w) => {
        const dates = { ...w.dateEdits };
        for (const [id, d] of edits) {
          if (d) dates[id] = d.toISOString();
          else delete dates[id];
        }
        return { ...w, dateEdits: dates };
      }),
    [],
  );

  /** Curve colour chosen for a trace; null goes back to the colour of its role */
  const setTraceColor = useCallback(
    (id: string, color: string | null) =>
      setWs((w) => {
        const traceColors = { ...w.traceColors };
        if (color) traceColors[id] = color;
        else delete traceColors[id];
        return { ...w, traceColors };
      }),
    [],
  );

  const byId = useMemo(() => new Map(traces.map((t) => [t.id, t])), [traces]);
  // Groups are rebuilt in an effect after the traces change, one render later. Until then, drop
  // files that are no longer loaded (just removed) so no screen looks up a file that is gone.
  const live = useMemo(
    () =>
      groups
        .filter((g) => traces.some((t) => t.transformerKey === g.key))
        .map((g) => ({
          ...g,
          rows: g.rows
            .map((r) => ({
              ...r,
              candidates: r.candidates.filter((id) => byId.has(id)),
              baselineId: r.baselineId && byId.has(r.baselineId) ? r.baselineId : null,
              testId: r.testId && byId.has(r.testId) ? r.testId : null,
            }))
            .filter((r) => r.candidates.length > 0),
        })),
    [groups, traces, byId],
  );
  // a device declared in the register but without files yet stays chosen: no other device is shown in its place
  const declaredOnly = !!activeGroup && !live.some((g) => g.key === activeGroup) && ws.devices.units.some((u) => u.serial === activeGroup);
  const group = declaredOnly ? null : (live.find((g) => g.key === activeGroup) ?? live[0] ?? null);

  // serial numbers met in the files join the device register, under the station and equipment their files name
  useEffect(() => {
    if (!ready || !std || !live.length) return;
    const found = live.map((g) => {
      const info = defaultInfo(g, traces, std);
      const files = traces.filter((t) => t.transformerKey === g.key);
      return { serial: g.key, station: info.substation, equipment: info.name !== g.key ? info.name : "", phase: phaseOfUnit(g.key, info.name, files.map((t) => t.sourceName)) };
    });
    setWs((w) => {
      const next = register(w.devices, found);
      return next === w.devices ? w : { ...w, devices: next };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, ready]);
  const results = useMemo(() => (std && group ? computeResults(group, byId, std, mode) : []), [std, group, byId, mode]);
  const worst = useMemo(() => {
    const out: Record<string, Classification | null> = {};
    if (!std) return out;
    for (const g of live) {
      const ok = computeResults(g, byId, std, mode).flatMap((r) => (r.result ? [r.result] : []));
      out[g.key] = ok.length ? transformerConclusion(ok, std).worst : null;
    }
    return out;
  }, [live, byId, std, mode]);
  const traceCount = useMemo(() => {
    const out: Record<string, number> = {};
    for (const t of traces) out[t.transformerKey] = (out[t.transformerKey] ?? 0) + 1;
    return out;
  }, [traces]);

  const firstOk = results.find((r) => r.result)?.row.key ?? null;
  const currentRow = rowKey && results.some((r) => r.row.key === rowKey && r.result) ? rowKey : firstOk;

  if (!std || !ready) {
    return <div className="boot">{errors.length && !std ? `Lỗi nạp bộ quy tắc: ${errors[0].message}` : "Đang nạp dữ liệu…"}</div>;
  }

  const needsResults = (v: View) => v === "results" || v === "detail" || v === "report";
  const disabled = (v: View) => (needsResults(v) && !results.some((r) => r.result)) || ((v === "trend" || v === "compare") && !live.length);
  // dates typed into the report before they followed the sessions are ignored: the sessions decide
  // report header: what the files say, the name and station of the device register over it, the user's edits last
  const baseInfo = (g: TransformerGroup): ReportInfo => {
    const at = locate(ws.devices, g.key);
    const base = defaultInfo(g, traces, std);
    return at ? { ...base, name: unitName(at.equipment, at.unit), substation: stationName(at.station) || base.substation } : base;
  };
  const info = group
    ? (({ baselineDate: _b, testDate: _t, ...edits }) => ({ ...baseInfo(group), ...edits }))(ws.infoEdits[group.key] ?? {})
    : null;
  const setMode = (m: GridMode) => setWs((w) => ({ ...w, mode: m }));

  // name and location of every transformer: read from the files, corrected by the user where wrong
  // name and location of every transformer: from the device register, else what the files say
  const identity: Record<string, Identity> = Object.fromEntries(
    live.map((g) => {
      const base = baseInfo(g);
      return [g.key, { name: base.name, place: base.substation }];
    }),
  );

  /** A serial number corrected in the register: the files of the old number move to the new one */
  const renameSerial = (from: string, to: string, tree: DeviceTree) => {
    const original = new Map(parsed.map((t) => [t.sha256, t.transformerKey]));
    const shas = filesOfGroup(from);
    setWs((w) => {
      const tx = { ...w.txEdits };
      for (const sha of shas) {
        if (to !== original.get(sha)) tx[sha] = to;
        else delete tx[sha];
      }
      // files of this number whose columns are still to be mapped
      for (const [sha, key] of Object.entries(tx)) if (key === from) tx[sha] = to;
      const move = <T,>(rec: Record<string, T>) => {
        if (!(from in rec)) return rec;
        const { [from]: v, ...rest } = rec;
        return { ...rest, [to]: v };
      };
      return { ...w, txEdits: tx, infoEdits: move(w.infoEdits), sessions: move(w.sessions), devices: tree };
    });
    // the groups hold the sessions and files chosen: they are found again under the new number
    setGroups((gs) => gs.map((g) => (g.key === from ? { ...g, key: to, serialNumber: to } : g)));
    if (activeGroup === from) setActiveGroup(to);
  };

  /** A node of the register deleted, with the measurement files of its serial numbers once confirmed */
  const deleteNode = async (ref: NodeRef, label: string) => {
    const serials = serialsUnder(ws.devices, ref);
    const shas = new Set(serials.flatMap((k) => [...filesOfGroup(k)]));
    const msg = shas.size
      ? `Xóa ${label} cùng ${shas.size} file đo của ${serials.length} số chế tạo khỏi trình duyệt này? Không hoàn tác được nếu chưa sao lưu.`
      : `Xóa ${label}?`;
    if (!window.confirm(msg)) return;
    if (!(await deleteFiles(shas))) return;
    setParsed((prev) => prev.filter((t) => !shas.has(t.sha256)));
    setWs((w) => ({ ...workspaceWithout(w, serials, shas), devices: removeNode(w.devices, ref) }));
    if (activeGroup && serials.includes(activeGroup)) setActiveGroup(null);
    setNotice(`Đã xóa ${label}${shas.size ? ` và ${shas.size} file đo` : ""}.`);
  };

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
                    onClick={() => {
                      if (editsError) setWs((w) => ({ ...w }));
                      void putFiles([...unsavedFiles.current.values()]);
                    }}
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
              onMode={setMode}
              onSessions={(b, t) => setGroups((gs) => gs.map((g) => (g.key === group.key ? setSessions(g, traces, b, t) : g)))}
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
              onTree={(tree) => setWs((w) => ({ ...w, devices: tree }))}
              onRenameSerial={renameSerial}
              onDelete={(ref, label) => void deleteNode(ref, label)}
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
              onBackup={onBackup}
              onRestore={onRestore}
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
              onFiles={onFiles}
              onGroups={setGroups}
              onSetDate={(ids, d) => setDates(ids.map((id) => [id, d]))}
              onSetDates={setDates}
              onRemove={onRemove}
              onClear={onClear}
              pending={pending}
              onMap={onMap}
              onSkipPending={(item) => setPending((prev) => prev.filter((x) => x !== item))}
              onSetMeasurement={(id, m) => {
                const original = parsed.find((t) => t.id === id);
                setWs((w) => {
                  const edits = { ...w.measurementEdits };
                  // null, or back to what the file says: drop the edit
                  if (m && original && !sameMeasurementId(m, measurementIdOf(original))) edits[id] = m;
                  else delete edits[id];
                  return { ...w, measurementEdits: edits };
                });
              }}
              onSetTransformer={(shas, key, from) => {
                const original = new Map(parsed.map((t) => [t.sha256, t.transformerKey]));
                setWs((w) => {
                  const tx = { ...w.txEdits };
                  for (const sha of shas) {
                    // empty, or back to the value in the file: drop the edit
                    if (key.trim() && key.trim() !== original.get(sha)) tx[sha] = key.trim();
                    else delete tx[sha];
                  }
                  return { ...w, txEdits: tx };
                });
                if (from && activeGroup === from) setActiveGroup(key.trim() || null);
              }}
              onAnalyze={(k) => {
                setActiveGroup(k);
                setView("results");
              }}
              onCompare={(k) => {
                setActiveGroup(k);
                setView("compare");
              }}
              onSaveGroup={onSaveGroup}
              onSaveAll={onSaveAll}
              onDeleteGroup={onDeleteGroup}
              onRestore={onRestore}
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
              onSetDates={setDates}
              colors={ws.traceColors}
              onColor={setTraceColor}
              onPick={(rowKey, field, id) =>
                setGroups((gs) =>
                  gs.map((g) => (g.key === group.key ? { ...g, rows: g.rows.map((x) => (x.key === rowKey ? { ...x, [field]: id } : x)) } : g)),
                )
              }
            />
          )}
          {view === "trend" && group && (
            <TrendView std={std} group={group} traces={traces} mode={mode} />
          )}
          {view === "compare" && group && <CompareView std={std} group={group} traces={traces} mode={mode} colors={ws.traceColors} onColor={setTraceColor} />}
          {view === "report" && group && info && (
            <ReportView
              std={std}
              group={group}
              results={results}
              info={info}
              onInfo={(next) => {
                const base = baseInfo(group);
                const diff = Object.fromEntries(Object.entries(next).filter(([k, v]) => base[k as keyof ReportInfo] !== v));
                setWs((w) => ({ ...w, infoEdits: { ...w.infoEdits, [group.key]: diff } }));
              }}
              onReset={() => setWs((w) => ({ ...w, infoEdits: { ...w.infoEdits, [group.key]: {} } }))}
              colors={ws.traceColors}
            />
          )}
          {(view === "help" || view === "about") && <HelpView key={view} std={std} initial={view === "help" ? "guide" : "about"} />}
          {view === "training" && <TrainingView std={std} mode={mode} profiles={ws.profiles} />}
          {view === "standards" && (
            <StandardsView
              std={std}
              profiles={ws.profiles}
              onDeleteProfile={(id) => setWs((w) => ({ ...w, profiles: w.profiles.filter((p) => p.id !== id) }))}
              onSaveRules={async (text) => {
                const v = await validateStandards(text, probeStandards);
                if (v.std) {
                  setStd(v.std);
                  setWs((w) => ({ ...w, customRules: text }));
                }
                return v.problems;
              }}
              onResetRules={async () => {
                setStd(await loadStandards());
                setWs((w) => ({ ...w, customRules: null }));
              }}
            />
          )}
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
