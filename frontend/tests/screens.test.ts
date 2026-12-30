// @vitest-environment jsdom
/** Detail and import screens: band zoom, second plot, what differs, filter of the pairs. */
import { act } from "react";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { $, $$, click, fra, goImport, open, reset, stored, textOf } from "./appHarness";

type Layout = { xaxis: { range?: number[] }; yaxis2: { title: { text: string } } };
const drawn = vi.hoisted(() => ({ layouts: [] as unknown[] }));
vi.mock("plotly.js-basic-dist-min", () => ({
  default: {
    react: async (el: { on?: unknown }, _data: unknown, layout: unknown) => {
      drawn.layouts.push(layout);
      el.on = () => undefined;
    },
    purge: () => undefined,
    Plots: { resize: () => undefined },
  },
}));

beforeEach(reset);
afterAll(reset);

const last = () => drawn.layouts.at(-1) as Layout;
const press = (el: HTMLElement) => act(async () => el.click());
const file = (m: string, y: number) => fra({ name: `${m}_${y}-05-10_08-00-00.csv`, serial: "SN-A", seed: y });

describe("Chi tiết phép đo", () => {
  beforeEach(async () => {
    await stored([file("1_A-a", 2019), file("1_A-a", 2026)]);
    await open();
    await click("SCT SN-A", ".device-tree");
    await click("Kết quả kỳ đo", ".device-panel");
    await click("Chi tiết", ".result-tabs");
  });

  it("bấm một dải Rxy: giản đồ phóng đến đúng dải đó, bấm lại về toàn dải", async () => {
    const [lf] = $$<HTMLButtonElement>(".band-row");
    expect($$(".band-row")).toHaveLength(3);
    await press(lf);
    expect(last().xaxis.range).toEqual([3, 5]);
    expect($(".band-row")!.getAttribute("aria-pressed")).toBe("true");
    await press($<HTMLButtonElement>(".band-row")!);
    expect(last().xaxis.range).toBeUndefined();
  });

  it("đồ thị phụ đổi giữa hiệu số và góc pha", async () => {
    expect(last().yaxis2.title.text).toBe("ΔdB");
    await click("Góc pha", ".plot-quick");
    expect(last().yaxis2.title.text).toBe("Góc pha (°)");
  });

  it("chọn dải khi đang ở tab khác thì mở lại giản đồ", async () => {
    await click("DL/T 911", ".detail-main > .tabs");
    expect($(".plot-stage")).toBeNull();
    await press($<HTMLButtonElement>(".band-row")!);
    expect($(".plot-stage")).not.toBeNull();
  });
});

describe("Nhập dữ liệu", () => {
  it("mỗi cặp một dòng; cảnh báo gấp lại nhưng còn đủ; cặp thiếu được đánh dấu", async () => {
    await stored([file("1_A-a", 2019), file("1_A-a", 2026), file("2_B-b", 2019)]);
    await open();
    await goImport();
    expect(textOf(".pair-table thead")).toContain("Baseline 10/05/2019");
    expect($$(".pair-table tbody tr")).toHaveLength(2);
    expect($$(".pair-table tr.miss").map((x) => x.textContent)).toEqual([expect.stringContaining("Thiếu lần đo")]);
    for (const d of $$(".pair-state details")) {
      expect(d.querySelector("summary")!.textContent).toBe(`${d.querySelectorAll("li").length} cảnh báo`);
    }
    expect($<HTMLButtonElement>(".pair-foot .primary")!.textContent).toContain("1 cặp");
  });
});
