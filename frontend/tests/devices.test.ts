/** Device register: substation -> equipment -> phase -> serial number. */
import { describe, expect, it } from "vitest";
import {
  addEquipment, addStation, addUnit, detectPhase, emptyTree, locate, mergeTrees, phaseOfUnit, register, removeNode, serialsUnder, stationName, treeFor, unitName, updateUnit,
} from "../src/devices";

describe("cây thiết bị", () => {
  it("nhận pha từ số chế tạo, tên máy hoặc tên file", () => {
    expect(detectPhase("SN100_Pha B")).toBe("B");
    expect(detectPhase("", "AT2 phase c")).toBe("C");
    expect(detectPhase("x_pha-a_2026.csv")).toBe("A");
    expect(detectPhase("SN-500", "T1")).toBe("3 pha");
    expect(detectPhase("Alpha")).toBe("3 pha");
  });

  it("nạp file tự thêm số chế tạo vào cây, dùng lại trạm và thiết bị cùng tên", () => {
    let t = register(emptyTree(), [
      { serial: "SN-A", station: "Trạm X", equipment: "AT2", phase: "A" },
      { serial: "SN-B", station: "trạm x ", equipment: "at2", phase: "B" },
      { serial: "SN-9", station: "", equipment: "", phase: "3 pha" },
    ]);
    expect(t.stations.map((s) => s.name)).toEqual(["Trạm X", "Chưa rõ trạm"]);
    expect(t.equipment.map((e) => e.name)).toEqual(["AT2", "SN-9"]);
    expect(locate(t, "SN-B")?.equipment.name).toBe("AT2");
    // already registered: nothing changes
    expect(register(t, [{ serial: "SN-A", station: "Khác", equipment: "Khác", phase: "C" }])).toBe(t);
    t = register(t, [{ serial: "SN-C", station: "Trạm X", equipment: "AT2", phase: "C" }]);
    const loc = locate(t, "SN-C")!;
    expect(unitName(loc.equipment, loc.unit)).toBe("AT2 Pha C");
  });

  it("thêm, sửa, xóa nút; số chế tạo không được trùng", () => {
    let [t, st] = addStation(emptyTree(), "Trạm Y");
    let eq;
    [t, eq] = addEquipment(t, st.id, "T1");
    t = addUnit(t, eq.id, "3 pha", "111")!;
    expect(addUnit(t, eq.id, "A", "111")).toBeNull();
    t = addUnit(t, eq.id, "A", "222")!;
    expect(updateUnit(t, "222", { serial: "111" })).toBeNull();
    t = updateUnit(t, "222", { serial: "333", phase: "B" })!;
    expect(locate(t, "333")?.unit.phase).toBe("B");
    expect(serialsUnder(t, { kind: "station", id: st.id }).sort()).toEqual(["111", "333"]);
    t = removeNode(t, { kind: "equipment", id: eq.id });
    expect([t.equipment.length, t.units.length, t.stations.length]).toEqual([0, 0, 1]);
  });

  it("gộp cây khi khôi phục sao lưu, lấy phần cây của một gói nhóm", () => {
    const a = register(emptyTree(), [{ serial: "1", station: "S", equipment: "E", phase: "3 pha" }]);
    const b = register(emptyTree(), [
      { serial: "2", station: "S", equipment: "E", phase: "A" },
      { serial: "3", station: "S2", equipment: "F", phase: "3 pha" },
    ]);
    const m = mergeTrees(a, b);
    expect(m.stations.map((s) => s.name)).toEqual(["S", "S2"]);
    expect(m.equipment.length).toBe(2);
    expect(m.units.map((u) => u.serial)).toEqual(["1", "2", "3"]);
    const part = treeFor(m, ["3"]);
    expect([part.stations.length, part.equipment.length, part.units.length]).toEqual([1, 1, 1]);
  });

  it("pha theo tên file chỉ khi mọi file cùng một pha; số chế tạo và tên máy được ưu tiên", () => {
    expect(phaseOfUnit("12345", "T1", ["1_Phase A.csv", "2_Phase B.csv", "3_Phase C.csv"])).toBe("3 pha");
    expect(phaseOfUnit("12345", "T1", ["1_Pha A.csv", "2_A-N.csv"])).toBe("3 pha");
    expect(phaseOfUnit("12345", "T1", ["1_x Pha A.csv", "2_y pha a.csv"])).toBe("A");
    expect(phaseOfUnit("SN_Pha C", "T1", ["1_Phase A.csv"])).toBe("C");
    expect(phaseOfUnit("12345", "T1", [])).toBe("3 pha");
  });

  it("tên thiết bị không lặp lại pha của máy một pha", () => {
    const name = (serial: string, equipment: string, phase: "A" | "B" | "3 pha") => {
      const at = locate(register(emptyTree(), [{ serial, station: "S", equipment, phase }]), serial)!;
      return [at.equipment.name, unitName(at.equipment, at.unit)];
    };
    expect(name("1", "AT2 Pha B", "B")).toEqual(["AT2", "AT2 Pha B"]);
    expect(name("1", "AT2_phase-b (220kV)", "B")).toEqual(["AT2 (220kV)", "AT2 (220kV) Pha B"]);
    expect(name("1", "T1 - 220kV (Pha B)", "B")).toEqual(["T1 - 220kV", "T1 - 220kV Pha B"]);
    expect(name("SN100_Pha B", "", "B")).toEqual(["SN100", "SN100 Pha B"]);
    expect(name("77", "Pha B", "B")).toEqual(["77", "77 Pha B"]);
    expect(name("Pha B", "", "B")).toEqual(["Pha B", "Pha B"]);
    expect(name("1", "Alpha B", "3 pha")).toEqual(["Alpha B", "Alpha B"]);
    // registered before the phase was taken out of the name
    expect(unitName({ id: "e", stationId: "s", name: "AT2 Pha B" }, { serial: "1", equipmentId: "e", phase: "B" })).toBe("AT2 Pha B");
  });

  it("khôi phục: vị trí trong bản sao lưu thay vị trí hiện có, trừ khi bản sao lưu chưa rõ trạm", () => {
    const auto = register(emptyTree(), [{ serial: "1", station: "", equipment: "", phase: "3 pha" }]);
    const fixed = register(emptyTree(), [{ serial: "1", station: "X", equipment: "AT1", phase: "A" }]);
    const place = (t: ReturnType<typeof emptyTree>) => [t.stations.map((s) => s.name), t.equipment.map((e) => e.name), t.units.map((u) => u.phase)];
    expect(place(mergeTrees(auto, fixed))).toEqual([["X"], ["AT1"], ["A"]]);
    expect(place(mergeTrees(fixed, auto))).toEqual([["X"], ["AT1"], ["A"]]);
    expect(stationName(auto.stations[0])).toBe("");
    // a unit moved between known stations leaves the nodes the user made
    const other = register(emptyTree(), [{ serial: "1", station: "Y", equipment: "T9", phase: "B" }]);
    expect(place(mergeTrees(fixed, other))).toEqual([["X", "Y"], ["AT1", "T9"], ["B"]]);
    // names of the backup are kept as written
    const named = { ...fixed, equipment: fixed.equipment.map((e) => ({ ...e, name: "AT1 Pha A" })) };
    expect(place(mergeTrees(emptyTree(), named))).toEqual([["X"], ["AT1 Pha A"], ["A"]]);
    // empty stations and equipment come along
    let [t, st] = addStation(emptyTree(), "Z");
    t = addEquipment(t, st.id, "T5")[0];
    t = addStation(t, "W")[0];
    expect(place(mergeTrees(fixed, t))).toEqual([["X", "Z", "W"], ["AT1", "T5"], ["A"]]);
  });
});
