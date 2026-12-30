/** Renumbering a model's colours for the slicer, and how much to flush between them. */
import { describe, expect, it } from "vitest";
import { flushTable, flushVolume } from "@/lib/bambu/flush";
import { coloursUsed, mapPaint, recolour } from "@/lib/model/recolour";
import { decodePaint, parse3mf, type Part3mf } from "@/lib/model/threemf";

const states = (code: string) => {
  const out: number[] = [];
  decodePaint(code, [0, 0, 0], [1, 0, 0], [0, 1, 0], (_a, _b, _c, s) => out.push(s));
  return out;
};
const part = (o: Partial<Part3mf> = {}): Part3mf => ({ item: 0, vertices: Float32Array.from([0, 0, 5, 10, 0, 5, 0, 10, 5, 0, 0, 15]), triangles: Uint32Array.from([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]), paint: [null, null, null, null], transform: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], filament: 1, kind: "normal_part", ...o });

describe("recolour", () => {
  it("renumbers painted pieces and keeps their shape, past filament 17 too", () => {
    // A triangle split in four: filaments 1, 2, 0 (the part's own) and 20.
    const code = [..."3" + "4" + "8" + "0" + "CF2"].reverse().join("");
    expect(states(code)).toHaveLength(4);
    const was = states(code);
    const to = (s: number) => ({ 1: 3, 2: 1, 20: 2 })[s] ?? 18;
    expect(states(mapPaint(code, to))).toEqual(was.map((s) => (s ? to(s) : 0)));
    expect(mapPaint(code, (s) => s)).toBe(code);
  });

  it("keeps parts and cut-aways, drops modifiers, and stands it in the middle of the plate", () => {
    const out = parse3mf(recolour([part({ filament: 3 }), part({ filament: 5, kind: "negative_part" }), part({ filament: 7, kind: "modifier_part" })], (n) => (n === 3 ? 2 : 1), 2, 'a "b" <c>'));
    expect(out.parts.map((p) => [p.kind, p.filament])).toEqual([["normal_part", 2], ["negative_part", 1]]);
    const z = out.positions.filter((_, i) => i % 3 === 2), x = out.positions.filter((_, i) => i % 3 === 0);
    expect([Math.min(...z), Math.max(...z), Math.min(...x), Math.max(...x)]).toEqual([0, 20, 80, 100]);
  });

  it("counts only colours you can see", () => {
    expect(coloursUsed([part({ filament: 1, paint: ["8", "8", "8", "8"] }), part({ filament: 4, kind: "modifier_part" })])).toEqual([2]);
  });
});

describe("flushing", () => {
  it("matches Orca's numbers, and flushes far more from dark to light", () => {
    expect(flushVolume("#000000", "#FFFFFF")).toBe(652); // 560 + 92
    expect(flushVolume("#FFFFFF", "#000000")).toBe(172); // 80 + 92
    expect(flushTable(["#000000", "#FFFFFF"])).toEqual(["0", "652", "172", "0"]);
  });
});
