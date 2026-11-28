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

/** Phase written in a serial number, equipment name or file name ("_Pha B", "phase C"); otherwise the whole transformer */
export function detectPhase(...texts: string[]): Phase {
  for (const t of texts) {
    const m = /(?:^|[^a-z])(?:pha|phase)[\s_-]*([abc])(?![a-z])/i.exec(t);
    if (m) return m[1].toUpperCase() as Phase;
  }
  return "3 pha";
}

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
  const missing = found.filter((f) => f.serial && !tree.units.some((u) => u.serial === f.serial));
  if (!missing.length) return tree;
  const stations = [...tree.stations];
  const equipment = [...tree.equipment];
  const units = [...tree.units];
  for (const f of missing) {
    const sName = f.station.trim() || "Chưa rõ trạm";
    let st = stations.find((s) => norm(s.name) === norm(sName));
    if (!st) stations.push((st = { id: newId("st"), name: sName }));
    const eName = f.equipment.trim() || f.serial;
    let eq = equipment.find((e) => e.stationId === st!.id && norm(e.name) === norm(eName));
    if (!eq) equipment.push((eq = { id: newId("eq"), stationId: st.id, name: eName }));
    units.push({ serial: f.serial, equipmentId: eq.id, phase: f.phase });
  }
  return { stations, equipment, units };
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

/** Registers merged (a restored backup or group package): same names are one node, units by serial number */
export function mergeTrees(cur: DeviceTree, inc: DeviceTree): DeviceTree {
  let out = cur;
  for (const u of inc.units) {
    const eq = inc.equipment.find((e) => e.id === u.equipmentId);
    const st = eq && inc.stations.find((s) => s.id === eq.stationId);
    if (eq && st) out = register(out, [{ serial: u.serial, station: st.name, equipment: eq.name, phase: u.phase }]);
  }
  // empty stations and equipment of the incoming register
  for (const s of inc.stations) if (!out.stations.some((x) => norm(x.name) === norm(s.name))) out = addStation(out, s.name)[0];
  for (const e of inc.equipment) {
    const st = inc.stations.find((s) => s.id === e.stationId);
    const mine = st && out.stations.find((x) => norm(x.name) === norm(st.name));
    if (mine && !out.equipment.some((x) => x.stationId === mine.id && norm(x.name) === norm(e.name))) out = addEquipment(out, mine.id, e.name)[0];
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

/** Display name of a unit: the equipment, with the phase for a single-phase unit */
export const unitName = (equipment: Equipment, unit: Unit) => (unit.phase === "3 pha" ? equipment.name : `${equipment.name} ${phaseLabel(unit.phase)}`);
