// @vitest-environment jsdom
/** What the user sees when the browser storage refuses to save or delete, and that a normal session survives a reload. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256Hex } from "../src/core/standards";
import { makeBackup, readBackup } from "../src/storage/backup";
import { emptyWorkspace, SfraStore } from "../src/storage/db";
import { $, click, downloads, field, fill, fra, frameFiles, goDevices, goImport, load, open, reload, reset, restoreAll, saved, settle, stored, textOf, tree, unknownCsv, until } from "./appHarness";

vi.mock("plotly.js-basic-dist-min", () => ({
  default: { react: async () => undefined, purge: () => undefined, Plots: { resize: () => undefined } },
}));

beforeEach(reset);
afterEach(() => vi.restoreAllMocks());
afterAll(reset);

const file = (year: number, seed = year) => fra({ name: `1_A-a_${year}-05-10_08-00-00.csv`, serial: "SN-A", seed });
const full = () => new DOMException("quota", "QuotaExceededError");
const refuse = (method: "putFiles" | "saveWorkspace" | "deleteFiles" | "clear" | "listFiles", e: Error = full()) =>
  vi.spyOn(SfraStore.prototype, method).mockRejectedValue(e);
const alertText = () => textOf(".storage-error");

const storedNames = async () => {
  const st = await SfraStore.open();
  const names = (await st.listFiles()).map((f) => f.name).sort();
  st.close();
  return names;
};

describe("luồng nhập → ghép cặp → kết quả → tải lại trang", () => {
  it("file, kỳ đo và kết quả còn nguyên sau khi tải lại, không báo lỗi lưu", async () => {
    await open();
    await goImport();
    await load("baseline", [file(2019)]);
    await load("test", [file(2026)]);
    expect(textOf(".pair-summary")).toContain("1/1 cặp");
    await click("Kết quả kỳ đo", ".rail");
    const verdict = textOf(".topbar-context");
    expect(verdict).toContain("10/05/2019 → 10/05/2026");
    await settle();
    await reload();
    expect(textOf(".topbar-context")).toBe(verdict);
    await goImport();
    expect([frameFiles("baseline"), frameFiles("test")]).toEqual([[file(2019).name], [file(2026).name]]);
    expect($(".storage-error")).toBeNull();
  });
});

describe("lưu thất bại", () => {
  it("chỉnh sửa: báo lỗi ở mọi màn hình; lưu lại được thì hết báo", async () => {
    await stored([file(2019)]);
    await open();
    const spy = refuse("saveWorkspace");
    await goImport();
    await fill($<HTMLSelectElement>(".target-bar select"), "SN-A");
    await click("Sửa ngày", ".load-frame.baseline");
    await fill($<HTMLInputElement>(".load-frame.baseline input[type=date]"), "2018-05-10");
    await click("Áp dụng cho", ".load-frame.baseline");
    expect(alertText()).toContain("Chưa lưu được các chỉnh sửa");
    expect(alertText()).toContain("đã đầy");
    await goDevices();
    expect(alertText()).toContain("Chưa lưu được các chỉnh sửa");
    await click("Thử lưu lại");
    expect(alertText()).toContain("Chưa lưu được các chỉnh sửa");
    spy.mockRestore();
    await click("Thử lưu lại");
    expect($(".storage-error")).toBeNull();
    expect(Object.values((await saved()).dateEdits)).toHaveLength(1);
  });

  it("file đo: báo lỗi, vẫn dùng được, không tính là đã lưu", async () => {
    await open();
    await goImport();
    const spy = refuse("putFiles");
    await load("baseline", [file(2019)]);
    expect(alertText()).toContain("Không lưu được 1 file đo");
    expect(frameFiles("baseline")).toHaveLength(1);
    expect(textOf(".rail-foot")).toContain("0 file đo");
    expect(document.body.textContent).not.toContain("Không đọc được");
    // the warning stays as long as the file is not stored
    await click("Thử lưu lại", ".storage-error");
    expect(alertText()).toContain("Không lưu được 1 file đo");
    spy.mockRestore();
    await click("Thử lưu lại", ".storage-error");
    expect($(".storage-error")).toBeNull();
    expect(await storedNames()).toEqual([file(2019).name]);
    expect(textOf(".rail-foot")).toContain("1 file đo");
  });

  it("CSV vừa ánh xạ cột: cũng báo lỗi", async () => {
    await open();
    await goImport();
    await load("baseline", [unknownCsv("1_A-a_2019-05-10_08-00-00.csv")]);
    refuse("putFiles");
    await fill(field("Tên hồ sơ hãng", ".mapping"), "Máy X");
    await click("Lưu hồ sơ và đọc file", ".mapping");
    await settle(80);
    expect(alertText()).toContain("Không lưu được 1 file đo");
    expect(textOf(".rail-foot")).toContain("0 file đo");
  });

  it("sao lưu: báo lỗi, không tải file nào", async () => {
    await stored([file(2019)]);
    await open();
    refuse("listFiles", new Error("đọc lỗi"));
    await click("Sao lưu (.zip)");
    expect(alertText()).toContain("Không tạo được file sao lưu: đọc lỗi");
    expect(downloads).toHaveLength(0);
  });
});

describe("sau khi một file đo không lưu được", () => {
  const refuseOnce = () => vi.spyOn(SfraStore.prototype, "putFiles").mockRejectedValueOnce(full());
  const oneUnsaved = async () => {
    await stored([file(2019)]);
    await open();
    await goImport();
    refuseOnce();
    await load("test", [file(2026)]);
    expect(await storedNames()).toEqual([file(2019).name]);
  };
  const namesIn = async (zip: Blob) => (await readBackup(await zip.arrayBuffer())).files.map((f) => f.name).sort();
  const both = [file(2019).name, file(2026).name];

  it("sao lưu và lưu nhóm có cả file chưa lưu; cảnh báo vẫn còn", async () => {
    await oneUnsaved();
    await click("Lưu nhóm (.zip)");
    await until(() => downloads.length === 1, "gói nhóm");
    expect(await namesIn(downloads[0])).toEqual(both);
    await goDevices();
    await click("Sao lưu (.zip)");
    await until(() => downloads.length === 2, "file sao lưu");
    expect(await namesIn(downloads[1])).toEqual(both);
    expect(alertText()).toContain("Không lưu được 1 file đo");
  });

  it("nạp lại đúng file đó: được lưu, hết cảnh báo, không nhân đôi", async () => {
    await oneUnsaved();
    await load("test", [file(2026)]);
    expect(await storedNames()).toEqual(both);
    expect(frameFiles("test")).toHaveLength(1);
    expect($(".storage-error")).toBeNull();
    expect(textOf(".rail-foot")).toContain("2 file đo");
  });

  it("bỏ file đó: hết cảnh báo, số file đang lưu vẫn đúng", async () => {
    await oneUnsaved();
    await click("Bỏ", ".load-frame.test");
    expect($(".storage-error")).toBeNull();
    expect(textOf(".rail-foot")).toContain("1 file đo");
    expect(await storedNames()).toEqual([file(2019).name]);
  });

  it("nạp file khác thành công, khôi phục nhiều gói: không che cảnh báo của file trước", async () => {
    await open();
    const zip = async (f: File) => {
      const bytes = new Uint8Array(await f.arrayBuffer());
      return makeBackup([{ sha256: await sha256Hex(bytes), name: f.name, bytes, size: bytes.length, addedAt: "" }], emptyWorkspace(), "1");
    };
    const packages = [await zip(file(2019)), await zip(file(2026))];
    refuseOnce();
    await restoreAll(packages);
    expect(await storedNames()).toEqual([file(2026).name]);
    expect(alertText()).toContain("Không lưu được 1 file đo");
    await goImport();
    await load("test", [file(2027)]);
    expect(alertText()).toContain("Không lưu được 1 file đo");
    expect(textOf(".rail-foot")).toContain("2 file đo");
    await click("Thử lưu lại", ".storage-error");
    expect(await storedNames()).toHaveLength(3);
    expect($(".storage-error")).toBeNull();
  });

  it("xóa toàn bộ: file chưa lưu cũng bỏ, hết cảnh báo", async () => {
    await oneUnsaved();
    await click("Xóa toàn bộ dữ liệu đã nạp");
    expect($(".storage-error")).toBeNull();
    expect(textOf(".rail-foot")).toContain("0 file đo");
  });
});

describe("xóa thất bại: báo lỗi và giữ nguyên dữ liệu", () => {
  const devices = tree(["Trạm X", "T1", "3 pha", "SN-A"]);
  beforeEach(async () => {
    await stored([file(2019), file(2026)], { devices });
    await open();
  });
  const intact = async () => {
    expect(alertText()).toContain("Dữ liệu được giữ nguyên");
    expect(textOf(".rail-foot")).toContain("2 file đo");
    await goImport();
    expect([frameFiles("baseline").length, frameFiles("test").length]).toEqual([1, 1]);
    expect(await storedNames()).toHaveLength(2);
    expect((await saved()).devices).toEqual(devices);
  };

  it("dữ liệu đo của một thiết bị", async () => {
    await goImport();
    refuse("deleteFiles");
    await click("Xóa dữ liệu đo");
    await intact();
  });
  it("toàn bộ dữ liệu", async () => {
    await goImport();
    refuse("clear");
    await click("Xóa toàn bộ dữ liệu đã nạp");
    await intact();
  });
  it("một nhánh của cây thiết bị; xóa lại được thì mất hẳn", async () => {
    const spy = refuse("deleteFiles");
    await click("SCT SN-A", ".device-tree");
    await click("Xóa", ".device-panel");
    await intact();
    spy.mockRestore();
    await goDevices();
    await click("SCT SN-A", ".device-tree");
    await click("Xóa", ".device-panel");
    await until(() => !$(".storage-error"), "hết báo lỗi");
    expect(await storedNames()).toEqual([]);
  });
});

describe("SfraStore.deleteFiles", () => {
  it("xóa đúng các file được nêu", async () => {
    await stored([file(2018), file(2019), file(2026)]);
    const st = await SfraStore.open();
    const all = await st.listFiles();
    await st.deleteFiles(all.filter((f) => !f.name.includes("2019")).map((f) => f.sha256));
    st.close();
    expect(await storedNames()).toEqual([file(2019).name]);
  });
});
