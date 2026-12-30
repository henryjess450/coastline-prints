/** The A1 Mini presets the site slices with: the printer's own routines and plate, not generic ones. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => JSON.parse(readFileSync(`slicer/presets/${f}`, "utf8")) as Record<string, string>;

describe("slicer presets", () => {
  it("load the chosen spool, heat the bed, and only level when asked", () => {
    const { machine_start_gcode: start, machine_end_gcode: end, change_filament_gcode: change } = read("machine.json");
    expect(start).toMatch(/machine: A1 mini/);
    expect(start).toMatch(/^M620 S\[initial_no_support_extruder\]A/m);
    expect(start).toMatch(/^M190 S\[bed_temperature_initial_layer_single\]/m);
    expect(start).toMatch(/judge_flag g29_before_print_flag\nM622 J1[\s\S]*?G29 A1/);
    expect(start).not.toMatch(/^G29( |$)/m); // never levels unconditionally
    expect(start).not.toMatch(/Y200/); // past the A1 Mini's plate
    // The purge line is on the plate, unless the model reaches that far forward.
    expect(start).toContain("G0 X68 Y{if first_layer_print_min[1] > 7}3{else}-2.5{endif} F30000");
    expect(start).not.toMatch(/^G0 X68 Y-2\.5/m);
    expect(end).toMatch(/G392 S0/);
    expect(change).toMatch(/A1mini/);
  });

  it("are for the textured plate", () => {
    for (const q of ["draft", "standard", "fine"]) expect(read(`process-${q}.json`).curr_bed_type).toBe("Textured PEI Plate");
    expect(read("process.json").curr_bed_type).toBe("Textured PEI Plate");
  });
});
