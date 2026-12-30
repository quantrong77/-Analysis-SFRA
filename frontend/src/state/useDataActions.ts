/** Everything the user does to the measurement data: import, pairing, edits, deletion, backup, rules. */
import { useCallback } from "react";
import type { PendingMapping } from "../components/CsvMapping";
import type { MeasurementId } from "../core/pairing";
import { parseFile, type CsvProfile } from "../core/parsers";
import { signatureOf } from "../core/parsers/genericCsv";
import type { GridMode } from "../core/resample";
import { loadStandards, sha256Hex, validateStandards } from "../core/standards";
import type { Trace } from "../core/types";
import { removeNode, serialsUnder, type DeviceTree, type NodeRef } from "../devices";
import type { ReportInfo } from "../report/info";
import { makeBackup, mergeWorkspace, readBackup, workspaceFor, workspaceWithout } from "../storage/backup";
import { emptyWorkspace, storageReason, type StoredFile } from "../storage/db";
import { canPickFolder, fileSafe, saveBlob, saveToFolder } from "../storage/saveFile";
import { newDeviceKey, setSessions, type FileRole, type LoadError } from "../workspace";
import { originalKeys, withDates, withMeasurement, withSerialRenamed, withTraceColor, withTransformer } from "./edits";
import { probeStandards, type Workspace } from "./useWorkspace";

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

export function useDataActions(data: Workspace) {
  const {
    std, setStd, parsed, setParsed, ws, setWs, groups, setGroups, setErrors, setNotice, pending, setPending, setBusy,
    activeGroup, setActiveGroup, setRowKey, parseStored, setRoles, traces, group, baseInfo, filesOfGroup,
  } = data;
  const { isOpen, putFiles, isUnsaved, allFiles, deleteFiles, clear, setStoreError } = data.files;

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
      await putFiles(files.filter((f) => okSha.has(f.sha256) || isUnsaved(f.sha256)));
      setParsed((prev) => [...prev, ...out]);
      return Object.assign(errs, { traces: out, waiting: maps.map((m) => m.sha256) });
    },
    [std, parsed, parseStored, putFiles, isUnsaved, ws.profiles],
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
      if (role) setRoles(stored.map((f) => f.sha256), role);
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
    [addStoredFiles, setRoles, parsed, pending, taken],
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
    if (!(await clear())) return;
    setParsed([]);
    setPending([]);
    setGroups([]);
    setWs((w) => ({ ...emptyWorkspace(), devices: w.devices }));
    setErrors([]);
    setRowKey(null);
  }, [clear]);

  const onBackup = useCallback(async () => {
    if (!isOpen() || !std) return;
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
  }, [isOpen, setStoreError, allFiles, ws, std]);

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

  /** One package (.zip) with the files and edits of some groups, in the backup format, so it can be imported again. */
  const groupPackage = useCallback(
    async (keys: string[]) => {
      if (!isOpen() || !std) throw new Error("Bộ nhớ trình duyệt chưa sẵn sàng");
      const shas = new Set(keys.flatMap((k) => [...filesOfGroup(k)]));
      const files = (await allFiles()).filter((f) => shas.has(f.sha256));
      return makeBackup(files, workspaceFor(ws, keys, shas), std.versionTag, keys);
    },
    [isOpen, allFiles, filesOfGroup, ws, std],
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

  /** A serial number corrected in the register */
  const renameSerial = (from: string, to: string, tree: DeviceTree) => {
    const original = originalKeys(parsed);
    const shas = filesOfGroup(from);
    setWs((w) => withSerialRenamed(w, from, to, tree, shas, original));
    // the groups hold the sessions and files chosen: they are found again under the new number
    setGroups((gs) => gs.map((g) => (g.key === from ? { ...g, key: to, serialNumber: to } : g)));
    if (activeGroup === from) setActiveGroup(to);
  };

  /** Files moved to another serial number on the import screen; `from` is the one they leave */
  const setTransformer = (shas: string[], key: string, from?: string) => {
    const original = originalKeys(parsed);
    setWs((w) => withTransformer(w, shas, key, original));
    if (from && activeGroup === from) setActiveGroup(key.trim() || null);
  };

  const setMeasurement = (id: string, m: MeasurementId | null) => {
    const original = parsed.find((t) => t.id === id);
    setWs((w) => withMeasurement(w, id, m, original));
  };

  const setDates = useCallback((edits: [string, Date | null][]) => setWs((w) => withDates(w, edits)), [setWs]);
  const setTraceColor = useCallback((id: string, color: string | null) => setWs((w) => withTraceColor(w, id, color)), [setWs]);
  const setMode = (mode: GridMode) => setWs((w) => ({ ...w, mode }));
  const setDevices = (devices: DeviceTree) => setWs((w) => ({ ...w, devices }));
  const skipPending = (item: PendingMapping) => setPending((prev) => prev.filter((x) => x !== item));
  const deleteProfile = (id: string) => setWs((w) => ({ ...w, profiles: w.profiles.filter((p) => p.id !== id) }));
  /** Ask the browser again to store what it refused */
  const retrySave = () => {
    if (data.files.editsError) setWs((w) => ({ ...w }));
    void data.files.retryUnsaved();
  };

  /** Sessions compared, for the transformer shown */
  const chooseSessions = (baseline: string, test: string) =>
    setGroups((gs) => gs.map((g) => (g.key === group?.key ? setSessions(g, traces, baseline, test) : g)));
  /** File used for one side of a measurement, for the transformer shown */
  const pickFile = (rowKey: string, field: "baselineId" | "testId", id: string | null) =>
    setGroups((gs) => gs.map((g) => (g.key === group?.key ? { ...g, rows: g.rows.map((x) => (x.key === rowKey ? { ...x, [field]: id } : x)) } : g)));

  /** Report header typed by the user: only what differs from the files and the register is kept */
  const setInfo = (next: ReportInfo) => {
    if (!group) return;
    const base = baseInfo(group);
    const diff = Object.fromEntries(Object.entries(next).filter(([k, v]) => base[k as keyof ReportInfo] !== v));
    setWs((w) => ({ ...w, infoEdits: { ...w.infoEdits, [group.key]: diff } }));
  };
  const resetInfo = () => {
    if (group) setWs((w) => ({ ...w, infoEdits: { ...w.infoEdits, [group.key]: {} } }));
  };

  /** Use an edited ruleset; what is wrong with it otherwise */
  const saveRules = async (text: string): Promise<string[]> => {
    const v = await validateStandards(text, probeStandards);
    if (v.std) {
      setStd(v.std);
      setWs((w) => ({ ...w, customRules: text }));
    }
    return v.problems;
  };
  const resetRules = async () => {
    setStd(await loadStandards());
    setWs((w) => ({ ...w, customRules: null }));
  };

  return {
    onMap, onFiles, onRemove, onClear, onBackup, onRestore, onSaveGroup, onSaveAll, onDeleteGroup, deleteNode, renameSerial, setTransformer, setMeasurement,
    setDates, setTraceColor, setMode, setDevices, skipPending, deleteProfile, retrySave, chooseSessions, pickFile, setInfo, resetInfo, saveRules, resetRules,
  };
}
