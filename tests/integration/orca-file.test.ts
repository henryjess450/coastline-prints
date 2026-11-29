/** A real file from OrcaSlicer on the PC (two 20 mm cubes, A1 Mini, PLA): the site reads it and badges it. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";

const { readSliced } = await import("@/lib/bambu/sliced");
const { brandPrintFile } = await import("@/lib/bambu/screen");
const file = new Uint8Array(readFileSync("tests/fixtures/orca-cube.gcode.3mf"));

describe("OrcaSlicer output", () => {
  it("has a time, grams and the PLA filament", () => {
    const { plates } = readSliced(file);
    expect(plates[0].seconds).toBeGreaterThan(60);
    expect(plates[0].grams).toBeGreaterThan(1);
    expect(plates[0].filaments[0].type).toMatch(/PLA/);
  });

  it("gets the badge even though the slicer made no picture", async () => {
    const out = unzipSync(await brandPrintFile(file, 1, { orderNumber: "CP-2611-K4QD", name: "Sam Rivers" }));
    expect([...out["Metadata/plate_1.png"].slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(out["Metadata/plate_1.gcode"].length).toBe(unzipSync(file)["Metadata/plate_1.gcode"].length);
  });
});
