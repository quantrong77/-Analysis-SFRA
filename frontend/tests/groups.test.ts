/** Winding named for each measurement: autotransformer (IEEE C57.149 4.6.1, 4.6.3) or separate windings. */
import { describe, expect, it } from "vitest";
import { analyzePair, measurementGroup } from "../src/core/analysis";
import { interpret } from "../src/core/training/interpret";
import { synthTrace } from "../src/core/training/synth";
import { std } from "./helpers";

const f = Array.from({ length: 400 }, (_, i) => 20 * 10 ** ((i * 5) / 399));
const trace = (label: string, items: Record<string, string> = {}, ground = "none") => {
  const t = synthTrace(label, label, f, f.map((v) => -30 + 10 * Math.sin(Math.log10(v) * 4)), f.map(() => 0));
  return { ...t, sections: [{ name: "testSetup", items }], setting: { ...t.setting, groundedTerminal: ground } };
};
const AUTO = { testTemplate: "1-Ph Auto with Tertiary" };

describe("tên cuộn dây của phép đo", () => {
  it("máy tự ngẫu: cuộn nối tiếp, cuộn chung, cuộn đệ tam", async () => {
    const s = await std;
    const name = (l: string) => measurementGroup(l, s, [trace(l, AUTO)]).label;
    expect(["A-a", "b-B", "H1-X1"].map(name)).toEqual(Array(3).fill("Cuộn nối tiếp"));
    expect(["a-N", "X1-H0X0"].map(name)).toEqual(Array(2).fill("Cuộn chung"));
    expect(name("A-N")).toBe("Cuộn nối tiếp + cuộn chung");
    expect(["3.1-3.2", "Y1-Y2", "Y1_A-Y2_A", "Y1-B-Y2-B"].map(name)).toEqual(Array(4).fill("Cuộn đệ tam"));
    expect(["A-Y1", "a-Y1"].map(name)).toEqual(Array(2).fill("Giữa các cuộn dây"));
  });

  it("máy có cuộn dây riêng, hoặc file không ghi loại máy", async () => {
    const s = await std;
    const name = (l: string) => measurementGroup(l, s, [trace(l, { testTemplate: "3-Ph Two Winding" })]).label;
    expect(["A-a", "A-N", "A-B", "a-N", "a-b", "Sweep 1"].map(name)).toEqual([
      "Giữa các cuộn dây", "Cuộn cao áp", "Cuộn cao áp", "Cuộn hạ áp", "Cuộn hạ áp", "Chưa phân loại",
    ]);
  });

  it("nhận máy tự ngẫu từ cột Autotransformer của FRAX; A-a có đầu nối đất là đo giữa các cuộn dây", async () => {
    const s = await std;
    const of = (v: string) => measurementGroup("A-a", s, [trace("A-a", { Autotransformer: v })]).id;
    expect([of("True"), of("False"), of("")]).toEqual(["series", "inter", "inter"]);
    expect(measurementGroup("A-a", s, [trace("A-a", AUTO, "a")]).id).toBe("inter");
  });

  it("một trong hai file ghi tự ngẫu là đủ; A-a khi đó được đối chiếu như phép đo hở mạch", async () => {
    const s = await std;
    const r = analyzePair(trace("A-a"), trace("A-a", AUTO), s);
    expect(r.group.id).toBe("series");
    expect(interpret(r, s).skipped).toBeNull();
    expect(interpret(analyzePair(trace("A-a"), trace("A-a"), s), s).skipped).not.toBeNull();
  });
});
