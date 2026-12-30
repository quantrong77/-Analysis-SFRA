// @vitest-environment jsdom
/** Import, device register, session choice, backup and report flows, run through the real App. */
import JSZip from "jszip";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { locate } from "../src/devices";
import { makeBackup } from "../src/storage/backup";
import { emptyWorkspace } from "../src/storage/db";
import {
  $, $$, click, confirms, downloads, field, fill, fra, frameFiles, goDevices, goImport, load, open, pickTarget, reload, reset, restore, saved, settle, shaOf, stored,
  target, textOf, tree, unknownCsv, until,
} from "./appHarness";

// jsdom has no canvas: plots are not drawn, report images are one white pixel
vi.mock("plotly.js-basic-dist-min", () => ({
  default: {
    react: async () => undefined, purge: () => undefined, Plots: { resize: () => undefined },
    toImage: async () => "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  },
}));

beforeEach(reset);
afterAll(reset);

const NONE = "(không rõ số chế tạo)";
const day = (y: number) => `${y}-05-10_08-00-00`;

async function mapColumns() {
  await fill(field("Tên hồ sơ hãng", ".mapping"), "Máy X");
  await click("Lưu hồ sơ và đọc file", ".mapping");
  await settle(80);
}

describe("#1 CSV cần ánh xạ cột giữ thiết bị đã chọn", () => {
  it("file vào đúng SN-A sau khi ánh xạ, không sinh thiết bị giả", async () => {
    await stored([], { devices: tree(["Trạm X", "T1", "3 pha", "SN-0"], ["Trạm X", "T2", "3 pha", "SN-A"]) });
    await open();
    await goImport();
    await pickTarget("SN-A");
    const f = unknownCsv(`1_A-a_${day(2019)}.csv`);
    await load("baseline", [f]);
    await mapColumns();
    expect(target()).toBe("SN-A");
    expect(frameFiles("baseline")).toEqual([f.name]);
    const ws = await saved();
    expect(ws.devices.units.map((u) => u.serial)).toEqual(["SN-0", "SN-A"]);
    expect(ws.txEdits[await shaOf(f)]).toBe("SN-A");
  });

  it("sửa số chế tạo trong lúc file chờ ánh xạ: file theo số mới", async () => {
    await stored([], { devices: tree(["Trạm X", "T2", "3 pha", "SN-A"]) });
    await open();
    await goImport();
    await pickTarget("SN-A");
    await load("baseline", [unknownCsv(`1_A-a_${day(2019)}.csv`)]);
    await goDevices();
    await click("SCT SN-A", ".device-tree");
    await fill(field("Số chế tạo", ".device-panel"), "SN-B");
    await click("Lưu", ".device-panel");
    await goImport();
    await mapColumns();
    expect((await saved()).devices.units.map((u) => u.serial)).toEqual(["SN-B"]);
    expect(frameFiles("baseline")).toHaveLength(1);
  });

  it("thiết bị mới, cả hai khung đều chờ ánh xạ (hai kiểu tiêu đề): vào cùng một thiết bị mới", async () => {
    await stored([fra({ name: `1_A-a_${day(2018)}.csv` })]);
    await open();
    await goImport();
    await pickTarget("__new__");
    await load("baseline", [unknownCsv(`1_A-a_${day(2019)}.csv`, 1)]);
    await load("test", [unknownCsv(`1_A-a_${day(2026)}.csv`, 2, "Freq;Ampl;Phase")]);
    await mapColumns();
    await mapColumns();
    expect(target()).not.toBe("__new__");
    expect(target()).not.toBe(NONE);
    expect([frameFiles("baseline").length, frameFiles("test").length]).toEqual([1, 1]);
    expect((await saved()).devices.units).toHaveLength(2);
  });
});

describe("file chờ ánh xạ trùng tên ở hai khung", () => {
  it.each([["cùng tiêu đề", undefined, 1], ["khác tiêu đề", "Freq;Ampl;Phase", 2]])("%s: không file nào bị mất", async (_, header, forms) => {
    await stored([], { devices: tree(["Trạm X", "T2", "3 pha", "SN-A"]) });
    await open();
    await goImport();
    await pickTarget("SN-A");
    const base = unknownCsv("1_A-a.csv", 1);
    const test = unknownCsv("1_A-a.csv", 2, header);
    await load("baseline", [base]);
    await load("test", [test]);
    await load("test", [test]); // the same file again is still one file
    expect(document.body.textContent).toContain("Cần ánh xạ cột (2 file)");
    for (let i = 0; i < forms; i++) await mapColumns();
    const ws = await saved();
    expect(ws.txEdits).toEqual({ [await shaOf(base)]: "SN-A", [await shaOf(test)]: "SN-A" });
    expect(textOf(".rail-foot")).toContain("2 file đo");
    for (const role of ["baseline", "test"]) expect(textOf(`.load-frame.${role}`)).toContain("1 đường đo chưa có ngày đo");
  });
});

describe("#2 xóa dữ liệu đo của một thiết bị", () => {
  it("vẫn chọn thiết bị vừa xóa dữ liệu; file nạp lại vào đúng thiết bị đó", async () => {
    const a = fra({ name: `1_A-a_${day(2019)}.csv`, serial: "SN-A" });
    const b = fra({ name: `1_A-a_${day(2020)}.csv`, serial: "SN-B", seed: 2 });
    await stored([a, b]);
    await open();
    await goImport();
    await pickTarget("SN-B");
    await click("Xóa dữ liệu đo");
    expect(target()).toBe("SN-B");
    const again = fra({ name: `1_A-a_${day(2021)}.csv`, serial: "SN-B", seed: 3 });
    await load("baseline", [again]);
    expect(frameFiles("baseline")).toEqual([again.name]);
    expect((await saved()).txEdits).toEqual({});
    await pickTarget("SN-A");
    expect(frameFiles("baseline")).toEqual([a.name]);
  });
});

describe("#3 chọn số chế tạo trong bảng thiết bị", () => {
  const devices = tree(["Trạm X", "AT1", "3 pha", "SN-A"], ["Trạm X", "AT2", "A", "111"]);
  it("thêm số chế tạo dưới thiết bị: màn hình nhập dữ liệu dùng số vừa thêm", async () => {
    await stored([fra({ name: `1_A-a_${day(2019)}.csv`, serial: "SN-A" })], { devices });
    await open();
    await click("SCT SN-A", ".device-tree");
    await click("AT2", ".device-tree");
    await fill(field("Số chế tạo", ".device-panel"), "222");
    await click("Thêm số chế tạo", ".device-panel");
    await goImport();
    expect(target()).toBe("222");
  });
  it("bấm số chế tạo trong danh sách của thiết bị: tương tự", async () => {
    await stored([fra({ name: `1_A-a_${day(2019)}.csv`, serial: "SN-A" })], { devices });
    await open();
    await click("SCT SN-A", ".device-tree");
    await click("AT2", ".device-tree");
    await click("SCT 111", ".device-panel");
    await goImport();
    expect(target()).toBe("111");
  });
});

describe("#4 hai khung cùng ngày đo", () => {
  it("mỗi khung giữ file của mình; Sửa ngày ở khung 1 tách thành hai kỳ", async () => {
    await open();
    await goImport();
    const files = (seed: number) => ["1_A-a", "2_B-b", "3_C-c", "4_A-N"].map((m, i) => fra({ name: `${m}_2026-05-10_0${seed}-0${i}-00.csv`, serial: "SN-A", seed: seed * 10 + i }));
    const base = files(1);
    const test = files(2);
    await load("baseline", base);
    await load("test", test);
    expect(frameFiles("baseline").sort()).toEqual(base.map((f) => f.name));
    expect(frameFiles("test").sort()).toEqual(test.map((f) => f.name));
    await click("Sửa ngày", ".load-frame.baseline");
    await fill($<HTMLInputElement>(".load-frame.baseline input[type=date]"), "2019-05-10");
    await click("Áp dụng cho 4 file", ".load-frame.baseline");
    expect(frameFiles("baseline").sort()).toEqual(base.map((f) => f.name));
    expect(frameFiles("test").sort()).toEqual(test.map((f) => f.name));
    expect(textOf(".pair-summary")).toContain("4/4 cặp");
    expect((await saved()).sessions["SN-A"]).toEqual({ baselineSession: "2019-05-10", testSession: "2026-05-10" });
  });
});

describe("#5 sửa số chế tạo giữ kỳ đã chọn", () => {
  const files = [
    fra({ name: `1_A-a_${day(2015)}.csv`, serial: "SN-X", seed: 1 }),
    fra({ name: `1_A-a_${day(2019)}.csv`, serial: "SN-X", seed: 2 }),
    fra({ name: "1_A-a_2019-05-10_09-00-00.csv", serial: "SN-X", seed: 3 }),
    fra({ name: `1_A-a_${day(2026)}.csv`, serial: "SN-X", seed: 4 }),
  ];
  const rename = async () => {
    await goDevices();
    await click("SCT SN-X", ".device-tree");
    await fill(field("Số chế tạo", ".device-panel"), "SN-Y");
    await click("Lưu", ".device-panel");
  };
  it.each([
    ["2019-05-10", "2026-05-10"],
    ["2026-05-10", "2015-05-10"],
  ])("%s → %s", async (baselineSession, testSession) => {
    await stored(files, { sessions: { "SN-X": { baselineSession, testSession } } });
    await open();
    await rename();
    const ws = await saved();
    expect(ws.sessions).toEqual({ "SN-Y": { baselineSession, testSession } });
    expect(ws.devices.units.map((u) => u.serial)).toEqual(["SN-Y"]);
  });
  it("file chọn tay trong bảng cặp đo cũng được giữ", async () => {
    await stored(files, { sessions: { "SN-X": { baselineSession: "2019-05-10", testSession: "2026-05-10" } } });
    await open();
    await goImport();
    await click("Đổi file");
    const id = `${await shaOf(files[1])}#0`; // the earlier of the two files of that day
    await fill($<HTMLSelectElement>("select[aria-label='File baseline']"), id);
    await rename();
    await goImport();
    expect($$(".pair-table .pair-file")[0].textContent).toContain(files[1].name);
  });
});

describe("#6 thiết bị mới lấy từ thông tin trong file", () => {
  it("file mang số chế tạo đã có: hiện thiết bị đó cùng file và báo rõ", async () => {
    await stored([fra({ name: `1_A-a_${day(2019)}.csv`, serial: "S" })]);
    await open();
    await goImport();
    await pickTarget("__new__");
    const f = fra({ name: `1_A-a_${day(2026)}.csv`, serial: "S", seed: 2 });
    await load("test", [f]);
    expect(target()).toBe("S");
    expect(frameFiles("test")).toEqual([f.name]);
    expect(textOf(".notice")).toContain("đã có");
  });
  it.each([["", NONE], ["Trạm X", "Trạm X"]])("file không ghi số chế tạo (trạm '%s'): không trộn vào máy không số chế tạo đã có", async (location, key) => {
    const old = fra({ name: `1_A-a_${day(2019)}.csv`, location });
    await stored([old]);
    await open();
    await goImport();
    expect(target()).toBe(key);
    await pickTarget("__new__");
    const f = fra({ name: `1_A-a_${day(2026)}.csv`, location, seed: 2 });
    await load("baseline", [f]);
    expect(target()).not.toBe(key);
    expect(target()).not.toBe("__new__");
    expect(frameFiles("baseline")).toEqual([f.name]);
    expect(textOf(".notice")).toContain("không ghi số chế tạo");
    await pickTarget(key);
    expect(frameFiles("baseline")).toEqual([old.name]);
  });
});

describe("#6 nhiều file trong một lần nạp", () => {
  it("file có số chế tạo riêng gộp vào máy không số chế tạo thì được báo", async () => {
    await open();
    await goImport();
    await load("baseline", [
      fra({ name: `1_A-a_${day(2019)}.csv` }),
      fra({ name: `2_B-b_${day(2019)}.csv`, seed: 2 }),
      fra({ name: `3_C-c_${day(2019)}.csv`, seed: 3, serial: "S9" }),
    ]);
    expect(frameFiles("baseline")).toHaveLength(3);
    expect(textOf(".notice")).toContain("1 file ghi số chế tạo khác (S9)");
  });
  it("vừa có file đọc được vừa có file chờ ánh xạ: cùng vào thiết bị mới theo số trong file", async () => {
    await stored([fra({ name: `1_A-a_${day(2018)}.csv`, serial: "SN-0" })]);
    await open();
    await goImport();
    await pickTarget("__new__");
    await load("baseline", [fra({ name: `1_A-a_${day(2019)}.csv`, serial: "SN-N", seed: 2 }), unknownCsv(`2_B-b_${day(2019)}.csv`)]);
    expect(target()).toBe("SN-N");
    await mapColumns();
    expect(frameFiles("baseline")).toHaveLength(2);
    expect((await saved()).devices.units.map((u) => u.serial)).toEqual(["SN-0", "SN-N"]);
  });
});

describe("#7, #8 pha và tên thiết bị khi tự thêm vào cây", () => {
  it("tên file ghi pha của cuộn dây được đo: máy vẫn là 3 pha", async () => {
    await open();
    await goImport();
    await load("baseline", ["1_Phase A", "2_Phase B", "3_Phase C"].map((m, i) => fra({ name: `${m}_${day(2019)}.csv`, serial: "12345", bay: "T1", seed: i })));
    expect((await saved()).devices.units).toMatchObject([{ serial: "12345", phase: "3 pha" }]);
  });
  it("mọi file cùng một pha: máy một pha", async () => {
    await open();
    await goImport();
    await load("baseline", ["1_HV Pha B", "2_LV Pha B"].map((m, i) => fra({ name: `${m}_${day(2019)}.csv`, serial: "12345", bay: "T1", seed: i })));
    expect((await saved()).devices.units).toMatchObject([{ serial: "12345", phase: "B" }]);
  });
  it("ba pha của AT2 nằm dưới một thiết bị, tên hiện pha một lần", async () => {
    await stored(["A", "B", "C"].flatMap((ph, i) => [2019, 2026].map((y) => fra({ name: `1_H-N_${day(y)}.csv`, serial: `S${ph}`, bay: `AT2 Pha ${ph}`, location: "Trạm X", seed: i * 10 + y }))));
    await open();
    const ws = await saved();
    expect(ws.devices.equipment.map((e) => e.name)).toEqual(["AT2"]);
    expect(ws.devices.units.map((u) => u.phase).sort()).toEqual(["A", "B", "C"]);
    await click("SCT SB", ".device-tree");
    await click("Kết quả kỳ đo", ".device-panel");
    expect(textOf(".topbar-tx")).toContain("AT2 Pha B (SB)");
    expect(document.body.textContent).not.toContain("Pha B Pha B");
  });
});

describe("#8 file không ghi tên thiết bị, pha nằm trong số chế tạo", () => {
  it("SN100_Pha A/B/C về một thiết bị SN100, tên hiện pha một lần, cả trong báo cáo", async () => {
    await stored(
      ["A", "B", "C"].flatMap((ph, i) =>
        [2019, 2026].map((y) => fra({ name: `1_H-N_${day(y)}.csv`, serial: `SN100_Pha ${ph}`, location: "Trạm X", seed: i * 10 + y })),
      ),
    );
    await open();
    const ws = await saved();
    expect(ws.devices.equipment.map((e) => e.name)).toEqual(["SN100"]);
    expect(ws.devices.units.map((u) => [u.serial, u.phase]).sort()).toEqual([["SN100_Pha A", "A"], ["SN100_Pha B", "B"], ["SN100_Pha C", "C"]]);
    await click("SCT SN100_Pha B", ".device-tree");
    await click("Kết quả kỳ đo", ".device-panel");
    expect(textOf(".topbar-tx")).toContain("SN100 Pha B (SN100_Pha B)");
    const text = await reportText();
    expect(text).toContain("SN100 Pha B");
    expect(text).not.toContain("Pha B Pha B");
  });
});

async function reportText() {
  await click("Báo cáo", ".result-tabs");
  await click("Xuất báo cáo .docx");
  await until(() => downloads.length, "file báo cáo");
  const zip = await JSZip.loadAsync(await downloads[downloads.length - 1].arrayBuffer());
  return (await zip.file("word/document.xml")!.async("string")).replace(/<[^>]+>/g, "");
}

describe("#9 báo cáo Word khi file không ghi trạm", () => {
  const two = (location: string) => [2019, 2026].map((y) => fra({ name: `1_A-a_${day(y)}.csv`, serial: "SN-A", bay: "T1", location, seed: y }));
  it("ô trạm để trống, báo cáo in '–', không in tên tạm", async () => {
    await stored(two(""));
    await open();
    await click("Kết quả kỳ đo", ".rail");
    const text = await reportText();
    expect(field("Trạm biến áp")!.value).toBe("");
    expect(text).toContain("TBA –");
    expect(text).not.toContain("Chưa rõ trạm");
  });
  it("tên trạm có thật vẫn được in", async () => {
    await stored(two("Trạm X"));
    await open();
    await click("Kết quả kỳ đo", ".rail");
    expect(await reportText()).toContain("TBA Trạm X");
  });
});

describe("#10 khôi phục sao lưu", () => {
  it("trạm, thiết bị, pha đã sửa trong bản sao lưu thay cho phần tự thêm", async () => {
    const f = fra({ name: `1_A-a_${day(2019)}.csv`, serial: "SN-A" });
    await stored([f]);
    await open();
    expect(locate((await saved()).devices, "SN-A")?.station.name).toBe("Chưa rõ trạm");
    await restore(await makeBackup([], { ...emptyWorkspace(), devices: tree(["Trạm X", "AT1", "A", "SN-A"]) }, "1"));
    const { devices } = await saved();
    const at = locate(devices, "SN-A")!;
    expect([at.station.name, at.equipment.name, at.unit.phase]).toEqual(["Trạm X", "AT1", "A"]);
    expect([devices.stations.length, devices.equipment.length, devices.units.length]).toEqual([1, 1, 1]);
  });
});

describe("#11 xóa toàn bộ dữ liệu đã nạp", () => {
  it("giữ cây thiết bị khai báo tay, kể cả sau khi tải lại trang", async () => {
    const devices = tree(["Trạm X", "AT1", "A", "1"], ["Trạm Y", "T2", "3 pha", "2"]);
    await stored([fra({ name: `1_A-a_${day(2019)}.csv`, serial: "2" })], { devices, dateEdits: { x: "2020-01-01T00:00:00Z" } });
    await open();
    await goImport();
    await click("Xóa toàn bộ dữ liệu đã nạp");
    const ws = await saved();
    expect(ws.devices).toEqual(devices);
    expect(ws.dateEdits).toEqual({});
    expect(confirms[0]).toContain("Cây thiết bị");
    expect(textOf(".rail-foot")).toContain("0 file đo");
    await reload();
    await goDevices();
    expect($$(".device-tree .node").map((x) => x.textContent)).toEqual([
      "Trạm X", "AT1", "Pha ASCT 1Chưa có dữ liệu", "Trạm Y", "T2", "3 phaSCT 2Chưa có dữ liệu",
    ]);
    expect((await saved()).devices).toEqual(devices);
  });
});

describe("#12 sao lưu khi chưa có file đo", () => {
  it("cây khai báo tay sao lưu được và khôi phục được ở máy khác", async () => {
    const devices = tree(["Trạm X", "AT1", "A", "1"], ["Trạm Y", "T2", "3 pha", "2"]);
    await stored([], { devices });
    await open();
    await click("Sao lưu (.zip)");
    await until(() => downloads.length, "file sao lưu");
    const zip = downloads[0];
    await reset();
    await open();
    await restore(zip);
    const back = (await saved()).devices;
    expect(back.units.map((u) => [locate(back, u.serial)?.station.name, locate(back, u.serial)?.equipment.name, u.phase, u.serial])).toEqual([
      ["Trạm X", "AT1", "A", "1"],
      ["Trạm Y", "T2", "3 pha", "2"],
    ]);
  });
  it("chưa có gì thì nút vẫn tắt", async () => {
    await open();
    expect($$<HTMLButtonElement>("button").find((b) => b.textContent === "Sao lưu (.zip)")!.disabled).toBe(true);
  });
});
