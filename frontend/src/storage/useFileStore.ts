/** The browser storage as the app uses it: measurement files, saved edits, and what the user is told when it refuses. */
import { useCallback, useRef, useState } from "react";
import { requestPersistence, SfraStore, storageReason, type StoredFile, type WorkspaceState } from "./db";

export interface StorageStatus {
  ok: boolean;
  message: string;
  fileCount: number;
}

export function useFileStore() {
  const store = useRef<SfraStore | null>(null);
  const [storage, setStorage] = useState<StorageStatus>({ ok: false, message: "Đang mở bộ nhớ trình duyệt…", fileCount: 0 });
  // what the browser storage refused: the edits (until a later save works) and the last deletion or backup
  const [editsError, setEditsError] = useState("");
  const [storeError, setStoreError] = useState("");
  // files in use but not stored, by sha256: kept until they are stored or removed, and part of every backup.
  // The ref is what running actions read; the state shows it.
  const unsavedFiles = useRef(new Map<string, StoredFile>());
  const [unsaved, setUnsaved] = useState({ count: 0, reason: "" });
  const saveSeq = useRef(0);

  /** Open the storage: what an earlier visit left */
  const open = useCallback(async () => {
    const st = await SfraStore.open();
    store.current = st;
    const [files, workspace] = await Promise.all([st.listFiles(), st.loadWorkspace()]);
    return { files, workspace };
  }, []);

  /** The stored files are read: ask the browser to keep them and show the storage as working */
  const opened = useCallback(async (fileCount: number) => {
    const persisted = await requestPersistence();
    setStorage({
      ok: true, fileCount,
      message: persisted ? "Dữ liệu lưu trong trình duyệt (đã yêu cầu lưu lâu dài)." : "Dữ liệu lưu trong trình duyệt.",
    });
  }, []);

  const unavailable = useCallback((e: unknown) => {
    setStorage({ ok: false, fileCount: 0, message: `Không dùng được bộ nhớ trình duyệt (${(e as Error).message}). Dữ liệu chỉ giữ đến khi tải lại trang.` });
  }, []);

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

  /** Delete every file and edit; false when the browser refused */
  const clear = useCallback(async (): Promise<boolean> => {
    try {
      await store.current?.clear();
      unsavedFiles.current.clear();
      setUnsaved({ count: 0, reason: "" });
      setStoreError("");
    } catch (e) {
      setStoreError(`Không xóa được dữ liệu trong trình duyệt: ${storageReason(e)}. Dữ liệu được giữ nguyên.`);
      return false;
    }
    setStorage((s) => ({ ...s, fileCount: 0 }));
    return true;
  }, []);

  const saveEdits = useCallback((ws: WorkspaceState) => {
    if (!store.current) return;
    const seq = ++saveSeq.current;
    // only the latest save tells whether the edits on screen are stored
    store.current.saveWorkspace(ws).then(
      () => seq === saveSeq.current && setEditsError(""),
      (e) => seq === saveSeq.current && setEditsError(`Chưa lưu được các chỉnh sửa vào trình duyệt: ${storageReason(e)}. Các chỉnh sửa sẽ mất nếu tải lại hoặc đóng trang.`),
    );
  }, []);

  const isOpen = useCallback(() => store.current !== null, []);
  const isUnsaved = useCallback((sha: string) => unsavedFiles.current.has(sha), []);
  const retryUnsaved = useCallback(() => putFiles([...unsavedFiles.current.values()]), [putFiles]);

  return {
    storage, editsError, storeError, setStoreError, unsaved,
    open, opened, unavailable, isOpen, putFiles, isUnsaved, retryUnsaved, allFiles, deleteFiles, clear, saveEdits,
  };
}
