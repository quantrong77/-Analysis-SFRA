/**
 * Runs the real App in jsdom, on an in-memory IndexedDB: files go in through the file inputs and
 * the buttons are clicked as a user does. Files are synthetic (no device data in the repository).
 */
import { IDBFactory } from "fake-indexeddb";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { vi } from "vitest";
import App from "../src/App";
import { sha256Hex } from "../src/core/standards";
import { emptyWorkspace, SfraStore, type WorkspaceState } from "../src/storage/db";

let root: Root | null = null;
/** Blobs the app offered for download, newest last */
export const downloads: Blob[] = [];
/** Texts of the confirmation dialogs shown; all are accepted */
export const confirms: string[] = [];

const readBlob = (b: Blob) =>
  new Promise<ArrayBuffer>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(b);
  });

/** Fresh browser: empty storage, no page */
export async function reset() {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
  downloads.length = 0;
  confirms.length = 0;
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.indexedDB = new IDBFactory();
  // missing in jsdom
  Blob.prototype.arrayBuffer = function (this: Blob) {
    return readBlob(this);
  };
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.scrollTo = () => undefined;
  window.confirm = (m?: string) => {
    confirms.push(m ?? "");
    return true;
  };
  URL.createObjectURL = (b: Blob | MediaSource) => {
    downloads.push(b as Blob);
    return "blob:test";
  };
  URL.revokeObjectURL = () => undefined;
  HTMLAnchorElement.prototype.click = () => undefined;
}

export interface Synthetic {
  /** file name; STT_PhepDo_date_time gives the measurement and its date */
  name: string;
  serial?: string;
  location?: string;
  bay?: string;
  /** makes the curve (and so the file) different */
  seed?: number;
}

const curve = (seed: number) =>
  Array.from({ length: 300 }, (_, i) => {
    const f = 20 * 10 ** ((i * 5) / 299);
    return [f, -40 - 15 * Math.sin(i / 12 + seed / 50) - i / 20, ((i * 3) % 170) - 85] as const;
  });

/** An FRA Data v2.0 file */
export function fra(o: Synthetic): File {
  const rows = curve(o.seed ?? 1).map(([f, m, p]) => `${f.toFixed(3)},${m.toFixed(4)},${m.toFixed(4)},${p.toFixed(2)}`);
  const text = [
    "[FRA Data v2.0],,,", "x freq,x RMS,x Peaks,x Phase", ...rows, ",,,", "",
    "[nameplate a.csv]", `Location,${o.location ?? ""}`, `Serial Number,${o.serial ?? ""}`, `Notes,${o.name}`, "[nameplate end]",
    '[apparatusLocation version="1"]', `bayId,${o.bay ?? ""}`, "",
  ].join("\n");
  return new File([text], o.name, { type: "text/csv" });
}

/** A CSV without units: the app has to ask for its columns */
export function unknownCsv(name: string, seed = 1, header = "Freq;Amplitude;Phase"): File {
  return new File([`${header}\n${curve(seed).map(([f, m, p]) => `${f.toFixed(3)};${(10 ** (m / 20)).toFixed(8)};${p.toFixed(2)}`).join("\n")}\n`], name);
}

export const shaOf = async (f: File) => sha256Hex(new Uint8Array(await f.arrayBuffer()));

/** What was already stored in this browser before the page opens */
export async function stored(files: File[], ws: Partial<WorkspaceState> = {}) {
  const st = await SfraStore.open();
  await st.putFiles(
    await Promise.all(
      files.map(async (f) => {
        const bytes = new Uint8Array(await f.arrayBuffer());
        return { sha256: await sha256Hex(bytes), name: f.name, bytes, size: bytes.length, addedAt: "2026-01-01T00:00:00Z" };
      }),
    ),
  );
  await st.saveWorkspace({ ...emptyWorkspace(), ...ws });
  st.close();
}

/** The workspace as the browser storage holds it now */
export async function saved(): Promise<WorkspaceState> {
  await settle();
  const st = await SfraStore.open();
  const ws = await st.loadWorkspace();
  st.close();
  return ws;
}

/** Let effects, file reading and storage finish */
export const settle = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

export async function until(ok: () => unknown, what: string) {
  await vi.waitFor(async () => {
    await settle(10);
    if (!ok()) throw new Error(`Chưa thấy: ${what}\n${document.body.textContent?.slice(0, 3000)}`);
  }, 8000);
}

export async function open() {
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  await act(async () => root!.render(createElement(App)));
  await until(() => $(".shell"), "màn hình chính");
  await settle();
}

/** Reload the tab: same browser storage, same address */
export async function reload() {
  const db = globalThis.indexedDB;
  const tab = Object.entries(sessionStorage);
  const { href } = window.location;
  await reset();
  globalThis.indexedDB = db;
  for (const [k, v] of tab) sessionStorage.setItem(k, v as string);
  window.history.replaceState(null, "", href);
  await open();
}

export const $ = <T extends Element = HTMLElement>(sel: string, within: ParentNode = document) => within.querySelector<T>(sel);
export const $$ = <T extends Element = HTMLElement>(sel: string, within: ParentNode = document) => [...within.querySelectorAll<T>(sel)];
export const textOf = (sel: string) => $(sel)?.textContent ?? "";

/** Click the button (or tree node) whose text contains `label` */
export async function click(label: string, within = "body") {
  const b = $$<HTMLButtonElement>(`${within} button`).find((x) => (x.textContent ?? "").includes(label));
  if (!b) throw new Error(`Không có nút "${label}" trong ${within}`);
  if (b.disabled) throw new Error(`Nút "${label}" đang tắt`);
  await act(async () => b.click());
  await settle();
}

/** Type or choose a value in a field */
export async function fill(el: HTMLInputElement | HTMLSelectElement | null, value: string) {
  if (!el) throw new Error("Không có ô nhập");
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle();
}

export const field = (label: string, within = "body") =>
  $$<HTMLLabelElement>(`${within} label`)
    .find((l) => (l.textContent ?? "").includes(label))
    ?.querySelector<HTMLInputElement | HTMLSelectElement>("input, select") ?? null;

async function choose(input: HTMLInputElement | null, files: File[]) {
  if (!input) throw new Error("Không có ô chọn file");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
  await settle(80);
  await until(() => !(document.body.textContent ?? "").includes("Đang xử lý…"), "đọc xong file");
}

/** Load files in frame 1 (baseline) or frame 2 (test) of the import screen */
export const load = (role: "baseline" | "test", files: File[]) => choose($(`.load-frame.${role} input[type=file]`), files);
/** Restore a backup from the device screen */
export const restoreAll = (zips: Blob[]) => choose($(".devices-view input[accept='.zip']"), zips.map((z, i) => new File([z], `saoluu${i + 1}.zip`)));
export const restore = (zip: Blob) => restoreAll([zip]);

export const goImport = () => click("Nhập dữ liệu", ".rail");
export const goDevices = () => click("Thiết bị", ".rail");
/** Device the import screen loads into ("__new__" = a new one from the files) */
export const target = () => $<HTMLSelectElement>(".target-bar select")!.value;
export const pickTarget = (v: string) => fill($<HTMLSelectElement>(".target-bar select"), v);
/** File names listed in a frame */
export const frameFiles = (role: "baseline" | "test") => $$(`.load-frame.${role} .frame-files .file-name`).map((x) => x.textContent);

/** Register with one equipment per line: [station, equipment, phase, serial] */
export function tree(...units: [string, string, "A" | "B" | "C" | "3 pha", string][]) {
  const st = [...new Set(units.map((u) => u[0]))];
  const eq = [...new Set(units.map((u) => `${u[0]}|${u[1]}`))];
  return {
    stations: st.map((name, i) => ({ id: `s${i}`, name })),
    equipment: eq.map((k, i) => ({ id: `e${i}`, stationId: `s${st.indexOf(k.split("|")[0])}`, name: k.split("|")[1] })),
    units: units.map((u) => ({ serial: u[3], phase: u[2], equipmentId: `e${eq.indexOf(`${u[0]}|${u[1]}`)}` })),
  };
}
