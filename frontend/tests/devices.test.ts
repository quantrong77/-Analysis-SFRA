/** Device register: substation -> equipment -> phase -> serial number. */
import { describe, expect, it } from "vitest";
import {
  addEquipment, addStation, addUnit, detectPhase, emptyTree, locate, mergeTrees, register, removeNode, serialsUnder, treeFor, unitName, updateUnit,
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
});
