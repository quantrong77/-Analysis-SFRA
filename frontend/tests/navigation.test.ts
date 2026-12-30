// @vitest-environment jsdom
/** Address of each screen: Back and Forward, reload, links to a screen. */
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashOf, viewOfHash, type View } from "../src/navigation";
import { $, click, fra, goDevices, goImport, open, reload, reset, settle, stored, textOf } from "./appHarness";

vi.mock("plotly.js-basic-dist-min", () => ({
  default: { react: async (el: { on?: unknown }) => void (el.on = () => undefined), purge: () => undefined, Plots: { resize: () => undefined } },
}));

beforeEach(reset);
afterAll(reset);

const VIEWS: View[] = ["overview", "import", "results", "detail", "trend", "compare", "report", "training", "standards", "help", "about"];
const at = () => [window.location.hash, textOf(".topbar-view")];
const files = (serial: string, seed: number) =>
  ["1_A-a", "2_B-b"].flatMap((m, i) => [2019, 2026].map((y) => fra({ name: `${m}_${y}-05-10_08-00-00.csv`, serial, seed: seed + i * 10 + y })));
const travel = async (n: number) => {
  const moved = new Promise((r) => window.addEventListener("popstate", r, { once: true }));
  await act(async () => {
    window.history.go(n);
    await moved;
  });
  await settle();
};

describe("địa chỉ màn hình", () => {
  it("mỗi màn hình một địa chỉ, đọc ngược lại đúng", () => {
    expect(new Set(VIEWS.map(hashOf)).size).toBe(VIEWS.length);
    expect(VIEWS.map((v) => viewOfHash(hashOf(v)))).toEqual(VIEWS);
    expect([viewOfHash(""), viewOfHash("#/khong-co")]).toEqual(["overview", null]);
  });

  it("liên kết trong trang Hướng dẫn: đi nơi khác rồi Back thì về Hướng dẫn", async () => {
    await open();
    await act(async () => $<HTMLButtonElement>(".tool-btn[aria-label='Hướng dẫn sử dụng']")!.click());
    window.history.pushState(null, "", "#help-faq");
    await goImport();
    await travel(-1);
    expect(at()).toEqual(["#help-faq", "Hướng dẫn sử dụng"]);
  });

  it("nút Back và Forward đi qua các màn hình đã mở", async () => {
    await stored(files("SN-A", 1));
    await open();
    await goImport();
    await click("Kết quả kỳ đo", ".rail");
    await click("Chi tiết", ".result-tabs");
    expect(at()).toEqual(["#/chi-tiet", "Kết quả kỳ đo › Chi tiết phép đo"]);
    await travel(-1);
    expect(at()).toEqual(["#/ket-qua", "Kết quả kỳ đo › Tổng hợp"]);
    await travel(-1);
    expect(at()).toEqual(["#/nhap-du-lieu", "Nhập dữ liệu"]);
    await travel(-1);
    expect(at()[1]).toBe("Thiết bị");
    await travel(3);
    expect(at()[0]).toBe("#/chi-tiet");
  });

  it("bấm lại màn hình đang mở không thêm bước vào lịch sử", async () => {
    await open();
    await goImport();
    const n = window.history.length;
    await goImport();
    expect(window.history.length).toBe(n);
  });

  it("tải lại trang: vẫn ở màn hình, thiết bị và phép đo đang xem; địa chỉ không có số chế tạo", async () => {
    await stored([...files("SN-A", 1), ...files("SN-B", 500)]);
    await open();
    await click("SCT SN-B", ".device-tree");
    await click("Kết quả kỳ đo", ".device-panel");
    await click("Chi tiết", ".result-tabs");
    await act(async () => $<HTMLButtonElement>("button[aria-label='Phép đo sau']")!.click());
    const measurement = () => $<HTMLSelectElement>("select[aria-labelledby='pick-label']")!.selectedOptions[0].textContent;
    const seen = [textOf(".topbar-tx"), measurement()];
    expect(seen[0]).toContain("SN-B");
    expect(seen[1]).toContain("B-b");
    await reload();
    expect(at()[0]).toBe("#/chi-tiet");
    expect([textOf(".topbar-tx"), measurement()]).toEqual(seen);
    expect(window.location.href).not.toContain("SN-B");
  });

  it("mở địa chỉ kết quả khi chưa có dữ liệu: về Thiết bị", async () => {
    window.history.replaceState(null, "", hashOf("detail"));
    await open();
    expect(at()).toEqual(["#/thiet-bi", "Thiết bị"]);
    expect($(".devices-view")).not.toBeNull();
  });

  it("mở địa chỉ kết quả khi đã có dữ liệu: vào thẳng màn hình đó", async () => {
    await stored(files("SN-A", 1));
    window.history.replaceState(null, "", hashOf("report"));
    await open();
    expect(at()[0]).toBe("#/bao-cao");
    expect(textOf(".result-tabs .on")).toContain("Báo cáo");
    await goDevices();
    expect(at()[0]).toBe("#/thiet-bi");
  });

  it("địa chỉ lạ: về màn hình đầu, không trắng trang", async () => {
    window.history.replaceState(null, "", "#/khong-co");
    await open();
    expect($(".devices-view")).not.toBeNull();
  });
});
