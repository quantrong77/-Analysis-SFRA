/**
 * Device register: substation -> equipment -> phase -> serial number. The serial number is the key
 * the measurement files are grouped by (transformerKey), so each leaf of the tree is one set of
 * measurements. Stored flat (stations, equipment, units) so empty stations and equipment can exist
 * before any file is loaded; the tree is read from it.
 */

export type Phase = "A" | "B" | "C" | "3 pha";
export const PHASES: Phase[] = ["3 pha", "A", "B", "C"];
export const phaseLabel = (p: Phase) => (p === "3 pha" ? "3 pha" : `Pha ${p}`);

export interface Station {
  id: string;
  name: string;
}
export interface Equipment {
  id: string;
  stationId: string;
  name: string;
}
/** One serial number: a single-phase unit of the equipment, or the whole three-phase transformer */
export interface Unit {
  serial: string;
  equipmentId: string;
  phase: Phase;
}
export interface DeviceTree {
  stations: Station[];
  equipment: Equipment[];
  units: Unit[];
}

export const emptyTree = (): DeviceTree => ({ stations: [], equipment: [], units: [] });

let seq = 0;
const newId = (prefix: string) =>
  `${prefix}-${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : `${Date.now().toString(36)}${seq++}`}`;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

const PHASE_RE = /(^|[^a-z])(?:pha|phase)[\s_-]*([abc])(?![a-z])/i;

/** Phase written in a serial number, equipment name or file name ("_Pha B", "phase C"); otherwise the whole transformer */
export function detectPhase(...texts: string[]): Phase {
  for (const t of texts) {
    const m = PHASE_RE.exec(t);
    if (m) return m[2].toUpperCase() as Phase;
  }
  return "3 pha";
}

/**
 * Phase of a transformer: from its serial number or name, else from its file names. A file name may
 * give the winding tested instead of the unit, so the files count only when all name the same phase.
 */
export function phaseOfUnit(serial: string, name: string, fileNames: string[]): Phase {
  const own = detectPhase(serial, name);
  if (own !== "3 pha") return own;
  const phases = new Set(fileNames.map((f) => detectPhase(f)));
  return phases.size === 1 ? [...phases][0] : "3 pha";
}

/** Equipment name without the phase its unit already carries: "AT2 Pha B" -> "AT2" */
function withoutPhase(name: string, phase: Phase): string {
  const m = PHASE_RE.exec(name);
  if (!m || phase !== m[2].toUpperCase()) return name;
  let before = name.slice(0, m.index) + m[1];
  let after = name.slice(m.index + m[0].length);
  if (/\(\s*$/.test(before) && /^\s*\)/.test(after)) {
    before = before.replace(/\(\s*$/, "");
    after = after.replace(/^\s*\)/, "");
  }
  return [before.replace(/[\s_,-]+$/, ""), after.replace(/^[\s_,-]+/, "")].filter(Boolean).join(" ");
}

/** Station of the devices whose files name no location; it stands for "not known", not for a real name */
const UNKNOWN_STATION = "Chưa rõ trạm";
const isUnknown = (s: Station) => norm(s.name) === norm(UNKNOWN_STATION);
/** Station name to print: empty while the station is not known */
export const stationName = (s: Station) => (isUnknown(s) ? "" : s.name);

/** Where a serial number sits in the tree */
export function locate(tree: DeviceTree, serial: string): { station: Station; equipment: Equipment; unit: Unit } | null {
  const unit = tree.units.find((u) => u.serial === serial);
  const equipment = unit && tree.equipment.find((e) => e.id === unit.equipmentId);
  const station = equipment && tree.stations.find((s) => s.id === equipment.stationId);
  return unit && equipment && station ? { station, equipment, unit } : null;
}

/** What a measurement group says about itself, to place it in the tree */
export interface Found {
  serial: string;
  station: string;
  equipment: string;
  phase: Phase;
}

/**
 * Serial numbers met in the measurement files but not in the register: added under the station and
 * equipment their files name (reused when one of that name exists), so importing fills the register.
 */
export function register(tree: DeviceTree, found: Found[]): DeviceTree {
  let out = tree;
  for (const f of found) {
    if (!f.serial || out.units.some((u) => u.serial === f.serial)) continue;
    const [next, eq] = ensureEquipment(
      out, f.station.trim() || UNKNOWN_STATION, withoutPhase(f.equipment.trim(), f.phase) || withoutPhase(f.serial, f.phase) || f.serial,
    );
    out = { ...next, units: [...next.units, { serial: f.serial, equipmentId: eq.id, phase: f.phase }] };
  }
  return out;
}

/** The station of that name, added when there is none */
function ensureStation(tree: DeviceTree, name: string): [DeviceTree, Station] {
  const st = tree.stations.find((s) => norm(s.name) === norm(name));
  return st ? [tree, st] : addStation(tree, name);
}

/** The equipment of that name in the station of that name, added when there is none */
function ensureEquipment(tree: DeviceTree, station: string, name: string): [DeviceTree, Equipment] {
  const [next, st] = ensureStation(tree, station);
  const eq = next.equipment.find((e) => e.stationId === st.id && norm(e.name) === norm(name));
  return eq ? [next, eq] : addEquipment(next, st.id, name);
}

export function addStation(tree: DeviceTree, name: string): [DeviceTree, Station] {
  const st = { id: newId("st"), name: name.trim() };
  return [{ ...tree, stations: [...tree.stations, st] }, st];
}

export function renameStation(tree: DeviceTree, id: string, name: string): DeviceTree {
  return { ...tree, stations: tree.stations.map((s) => (s.id === id ? { ...s, name: name.trim() } : s)) };
}

export function addEquipment(tree: DeviceTree, stationId: string, name: string): [DeviceTree, Equipment] {
  const eq = { id: newId("eq"), stationId, name: name.trim() };
  return [{ ...tree, equipment: [...tree.equipment, eq] }, eq];
}

export function updateEquipment(tree: DeviceTree, id: string, patch: Partial<Pick<Equipment, "name" | "stationId">>): DeviceTree {
  return {
    ...tree,
    equipment: tree.equipment.map((e) => (e.id === id ? { ...e, ...patch, name: (patch.name ?? e.name).trim() } : e)),
  };
}

/** A new serial number under an equipment; refused when the number is already in the register */
export function addUnit(tree: DeviceTree, equipmentId: string, phase: Phase, serial: string): DeviceTree | null {
  const s = serial.trim();
  if (!s || tree.units.some((u) => u.serial === s)) return null;
  return { ...tree, units: [...tree.units, { serial: s, equipmentId, phase }] };
}

/** Phase, equipment or serial number of a unit; refused when the new number belongs to another unit */
export function updateUnit(tree: DeviceTree, serial: string, patch: Partial<Unit>): DeviceTree | null {
  const next = patch.serial?.trim();
  if (next !== undefined && (!next || (next !== serial && tree.units.some((u) => u.serial === next)))) return null;
  return { ...tree, units: tree.units.map((u) => (u.serial === serial ? { ...u, ...patch, serial: next ?? u.serial } : u)) };
}

export type NodeRef = { kind: "station"; id: string } | { kind: "equipment"; id: string } | { kind: "unit"; serial: string };

/** Serial numbers inside a node: their measurement files go with it when it is deleted */
export function serialsUnder(tree: DeviceTree, ref: NodeRef): string[] {
  if (ref.kind === "unit") return [ref.serial];
  const eqIds =
    ref.kind === "equipment" ? [ref.id] : tree.equipment.filter((e) => e.stationId === ref.id).map((e) => e.id);
  return tree.units.filter((u) => eqIds.includes(u.equipmentId)).map((u) => u.serial);
}

export function removeNode(tree: DeviceTree, ref: NodeRef): DeviceTree {
  if (ref.kind === "unit") return { ...tree, units: tree.units.filter((u) => u.serial !== ref.serial) };
  const eqIds = ref.kind === "equipment" ? [ref.id] : tree.equipment.filter((e) => e.stationId === ref.id).map((e) => e.id);
  return {
    stations: ref.kind === "station" ? tree.stations.filter((s) => s.id !== ref.id) : tree.stations,
    equipment: tree.equipment.filter((e) => !eqIds.includes(e.id)),
    units: tree.units.filter((u) => !eqIds.includes(u.equipmentId)),
  };
}

/**
 * Registers merged (a restored backup or group package): same names are one node, units by serial
 * number. A unit in both goes where the incoming register has it, unless that is only "station not
 * known" while the current one knows the station.
 */
export function mergeTrees(cur: DeviceTree, inc: DeviceTree): DeviceTree {
  let out = cur;
  for (const u of inc.units) {
    const at = locate(inc, u.serial);
    if (!at) continue;
    const mine = locate(out, u.serial);
    if (mine && isUnknown(at.station) && !isUnknown(mine.station)) continue;
    const [next, eq] = ensureEquipment(out, at.station.name, at.equipment.name);
    const unit: Unit = { serial: u.serial, equipmentId: eq.id, phase: u.phase };
    out = { ...next, units: mine ? next.units.map((x) => (x.serial === u.serial ? unit : x)) : [...next.units, unit] };
    // the place it was given automatically, for want of a station, goes when nothing is left there
    if (mine && isUnknown(mine.station) && !out.units.some((x) => x.equipmentId === mine.equipment.id)) {
      out = removeNode(out, { kind: "equipment", id: mine.equipment.id });
      if (!out.equipment.some((e) => e.stationId === mine.station.id)) out = removeNode(out, { kind: "station", id: mine.station.id });
    }
  }
  // empty stations and equipment of the incoming register
  for (const s of inc.stations) {
    const equipment = inc.equipment.filter((e) => e.stationId === s.id);
    if (!equipment.length) out = ensureStation(out, s.name)[0];
    for (const e of equipment) if (!inc.units.some((u) => u.equipmentId === e.id)) out = ensureEquipment(out, s.name, e.name)[0];
  }
  return out;
}

/** The part of the register that holds the given serial numbers (a group package) */
export function treeFor(tree: DeviceTree, serials: string[]): DeviceTree {
  const units = tree.units.filter((u) => serials.includes(u.serial));
  const equipment = tree.equipment.filter((e) => units.some((u) => u.equipmentId === e.id));
  const stations = tree.stations.filter((s) => equipment.some((e) => e.stationId === s.id));
  return { stations, equipment, units };
}

/** Display name of a unit: the equipment, with the phase for a single-phase unit (once, when the equipment is named after it) */
export const unitName = (equipment: Equipment, unit: Unit) =>
  unit.phase === "3 pha" || detectPhase(equipment.name) === unit.phase ? equipment.name : `${equipment.name} ${phaseLabel(unit.phase)}`;
