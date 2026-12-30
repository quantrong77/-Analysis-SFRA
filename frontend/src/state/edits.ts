/** Pure functions between what was read from the files, the user's edits and what the screens show. */
import { NO_SERIAL } from "../core/parsers/common";
import { measurementIdOf, sameMeasurementId, withMeasurementId, type MeasurementId, type TransformerGroup } from "../core/pairing";
import type { Trace } from "../core/types";
import type { DeviceTree } from "../devices";
import type { WorkspaceState } from "../storage/db";

type Edited = Pick<WorkspaceState, "hidden" | "dateEdits" | "txEdits" | "measurementEdits">;

/** The traces read from the files with the user's edits applied */
export function editedTraces(parsed: Trace[], ws: Edited): Trace[] {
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
}

/**
 * Groups are rebuilt in an effect after the traces change, one render later. Until then, drop
 * files that are no longer loaded (just removed) so no screen looks up a file that is gone.
 */
export function liveGroups(groups: TransformerGroup[], traces: Trace[], byId: Map<string, Trace>): TransformerGroup[] {
  return groups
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
    }));
}

/** Serial number each file was read with, by sha256 */
export const originalKeys = (parsed: Trace[]): Map<string, string> => new Map(parsed.map((t) => [t.sha256, t.transformerKey]));

/** Measurement times entered by the user, per trace; null restores the time read from the file. */
export function withDates(w: WorkspaceState, edits: [string, Date | null][]): WorkspaceState {
  const dates = { ...w.dateEdits };
  for (const [id, d] of edits) {
    if (d) dates[id] = d.toISOString();
    else delete dates[id];
  }
  return { ...w, dateEdits: dates };
}

/** Curve colour chosen for a trace; null goes back to the colour of its role */
export function withTraceColor(w: WorkspaceState, id: string, color: string | null): WorkspaceState {
  const traceColors = { ...w.traceColors };
  if (color) traceColors[id] = color;
  else delete traceColors[id];
  return { ...w, traceColors };
}

/** STT, label and shorted terminals of a trace; null, or back to what the file says, drops the edit */
export function withMeasurement(w: WorkspaceState, id: string, m: MeasurementId | null, original: Trace | undefined): WorkspaceState {
  const edits = { ...w.measurementEdits };
  if (m && original && !sameMeasurementId(m, measurementIdOf(original))) edits[id] = m;
  else delete edits[id];
  return { ...w, measurementEdits: edits };
}

/** Files moved to a serial number; empty, or back to the value in the file, drops the edit */
export function withTransformer(w: WorkspaceState, shas: Iterable<string>, key: string, original: Map<string, string>): WorkspaceState {
  const tx = { ...w.txEdits };
  for (const sha of shas) {
    if (key.trim() && key.trim() !== original.get(sha)) tx[sha] = key.trim();
    else delete tx[sha];
  }
  return { ...w, txEdits: tx };
}

/** A serial number corrected in the register: its files and everything kept under the old number move to the new one */
export function withSerialRenamed(
  w: WorkspaceState, from: string, to: string, tree: DeviceTree, shas: Iterable<string>, original: Map<string, string>,
): WorkspaceState {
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
}
