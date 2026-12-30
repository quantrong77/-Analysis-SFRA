/**
 * State of the measurement work: rules, traces, the user's edits, the groups and their results.
 * What is shown is derived here; what changes it is in useDataActions.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PendingMapping } from "../components/CsvMapping";
import { classify, type Classification } from "../core/dlt911";
import type { TransformerGroup } from "../core/pairing";
import { NeedsMappingError, parseFile, type CsvProfile } from "../core/parsers";
import { transformerConclusion } from "../core/rules";
import { loadStandards, validateStandards, type Standards } from "../core/standards";
import type { Trace } from "../core/types";
import { locate, phaseOfUnit, register, stationName, unitName } from "../devices";
import { defaultInfo, type ReportInfo } from "../report/info";
import { emptyWorkspace, type StoredFile, type WorkspaceState } from "../storage/db";
import { useFileStore } from "../storage/useFileStore";
import { applyRoles, computeResults, placeSingle, regroup, type FileRole, type LoadError } from "../workspace";
import { editedTraces, liveGroups } from "./edits";

/** Exercise a ruleset on fixed values so an edited YAML that cannot run is rejected before use. */
export function probeStandards(s: Standards) {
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

const CURRENT_KEY = "sfra.current";
interface Current {
  device: string | null;
  row: string | null;
}

/** Device and measurement in work in this tab before it was reloaded */
function readCurrent(): Current {
  try {
    return { device: null, row: null, ...(JSON.parse(sessionStorage.getItem(CURRENT_KEY) ?? "{}") as Partial<Current>) };
  } catch {
    return { device: null, row: null };
  }
}

export function useWorkspace() {
  const files = useFileStore();
  const { open: openStore, opened, unavailable, saveEdits } = files;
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
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [rowKey, setRowKey] = useState<string | null>(null);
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
        const { files, workspace: w } = await openStore();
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
        const cur = readCurrent();
        if (cur.device && w.devices.units.some((u) => u.serial === cur.device)) {
          setActiveGroup(cur.device);
          setRowKey(cur.row);
        }
        await opened(files.length);
      } catch (e) {
        setStd(s);
        unavailable(e);
      }
      setReady(true);
    })();
  }, [parseStored, openStore, opened, unavailable]);

  // a reload stays on the same device and measurement
  useEffect(() => {
    if (!ready) return;
    try {
      sessionStorage.setItem(CURRENT_KEY, JSON.stringify({ device: activeGroup, row: rowKey } satisfies Current));
    } catch {
      /* storage blocked: a reload starts from the first device */
    }
  }, [ready, activeGroup, rowKey]);

  // persist workspace edits
  useEffect(() => {
    if (ready) saveEdits(ws);
  }, [ws, ready, saveEdits]);

  const traces = useMemo(
    () => editedTraces(parsed, ws),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parsed, ws.hidden, ws.dateEdits, ws.txEdits, ws.measurementEdits],
  );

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

  /** Files about to be read through a frame: remembered per file (shown in its frame after a reload) and applied to the sessions once parsed */
  const setRoles = useCallback((shas: string[], role: FileRole) => {
    for (const sha of shas) freshRoles.current.set(sha, role);
    setWs((w) => ({ ...w, fileRoles: { ...w.fileRoles, ...Object.fromEntries(shas.map((sha) => [sha, role])) } }));
    setRoleTick((n) => n + 1);
  }, []);

  const byId = useMemo(() => new Map(traces.map((t) => [t.id, t])), [traces]);
  const live = useMemo(() => liveGroups(groups, traces, byId), [groups, traces, byId]);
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

  // dates typed into the report before they followed the sessions are ignored: the sessions decide
  // report header: what the files say, the name and station of the device register over it, the user's edits last
  const baseInfo = (g: TransformerGroup): ReportInfo => {
    const at = locate(ws.devices, g.key);
    const base = defaultInfo(g, traces, std!);
    return at ? { ...base, name: unitName(at.equipment, at.unit), substation: stationName(at.station) || base.substation } : base;
  };
  const info = std && group
    ? (({ baselineDate: _b, testDate: _t, ...edits }) => ({ ...baseInfo(group), ...edits }))(ws.infoEdits[group.key] ?? {})
    : null;

  // name and location of every transformer: from the device register, else what the files say
  const identity: Record<string, Identity> = Object.fromEntries(
    (std ? live : []).map((g) => {
      const base = baseInfo(g);
      return [g.key, { name: base.name, place: base.substation }];
    }),
  );

  const filesOfGroup = useCallback(
    (key: string) => new Set(traces.filter((t) => t.transformerKey === key).map((t) => t.sha256)),
    [traces],
  );

  return {
    files, std, setStd, parsed, setParsed, ws, setWs, groups, setGroups, errors, setErrors, notice, setNotice, pending, setPending, busy, setBusy, ready,
    activeGroup, setActiveGroup, rowKey, setRowKey, mode, parseStored, setRoles, traces, live, group, results, worst, traceCount, currentRow,
    baseInfo, info, identity, filesOfGroup,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
