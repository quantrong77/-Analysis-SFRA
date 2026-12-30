// @vitest-environment jsdom
/** Names of the measurements are those written in the files; two instruments write them differently. */
import { act } from "react";
import { afterAll, beforeEach, expect, it, vi } from "vitest";
import { originalName, pairedName, withMeasurementId } from "../src/core/pairing";
import { synthTrace } from "../src/core/training/synth";
import { $$, click, fra, open, reset, stored, textOf } from "./appHarness";

vi.mock("plotly.js-basic-dist-min", () => ({
  default: { react: async (el: { on?: unknown }) => void (el.on = () => undefined), purge: () => undefined, Plots: { resize: () => undefined } },
}));

beforeEach(reset);
afterAll(reset);

const t = (name: string) => synthTrace(name, name, [20, 2e6], [-10, -20], [0, 0]);

it("giữ tên trong file dù phép đo đã được gán lại; bỏ phần ngày giờ", () => {
  const frax = withMeasurementId(t("HA-MA"), { index: null, label: "A-a", shorted: "" });
  const doble = { ...t("A-a"), traceName: "A-a_2026-01-02_03-04-05" };
  expect([frax.label, originalName(frax), originalName(doble)]).toEqual(["A-a", "HA-MA", "A-a"]);
  expect(pairedName([[frax, doble]])).toBe("HA-MA / A-a");
  expect(pairedName([[doble, doble]])).toBe("A-a");
  expect(pairedName([[t("H1-X1"), t("A-a")], [t("H2-X2"), t("B-b")]])).toBe("H1-X1, H2-X2 / A-a, B-b");
});

it("CSV khác không có tên bên trong: lấy từ tên file, trước khi sửa", () => {
  const g = { ...t("B-N"), formatId: "generic_csv", traceName: "5_B-N_2026" };
  expect(originalName(withMeasurementId(g, { index: 1, label: "A-N", shorted: "" }))).toBe("B-N");
});

it("màn hình Kết quả: nút lọc mang tên trong file, các pha của một phép đo chung một nút", async () => {
  const files = ["1_A-a", "2_B-b", "3_Do thu"].flatMap((m) =>
    [2019, 2026].map((y) => fra({ name: `${m}_${y}-05-10_08-00-00.csv`, serial: "SN-A", seed: y })),
  );
  await stored(files);
  await open();
  await click("SCT SN-A", ".device-tree");
  await click("Kết quả kỳ đo", ".device-panel");
  const chips = $$<HTMLButtonElement>(".chips button");
  expect(chips).toHaveLength(3);
  expect(chips[1].textContent).toContain("(2)");
  await act(async () => chips[1].click());
  expect($$("table.results tbody tr")).toHaveLength(2);
  expect(textOf("table.results thead")).toContain("Tên trong file gốc");
  for (const old of ["Xuyên cuộn", "Khác (", "Cuộn nối tiếp"]) expect(textOf("main")).not.toContain(old);
});
