import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import jpeg from "jpeg-js";
import { printers } from "@config/printers";
import { checkWindow, shopTime } from "@/lib/bambu/window";
import { NotSlicedError, readSliced } from "@/lib/bambu/sliced";
import { changedShare, DEFAULT_AREA, plateGrid } from "@/lib/bambu/camera";
import { assignPrinter } from "@/lib/printers/fit";

const rules = { printerId: "a1-mini", mustEndBy: "21:15", earliestStart: "07:00", bufferMin: 10, autoPrepare: true };
const at = (date: string, hhmm: string) => shopTime(date, hhmm);

describe("the 9:15 pm print window", () => {
  it("knows shop time across daylight saving", () => {
    expect(at("2026-12-03", "21:15").toISOString()).toBe("2026-12-04T05:15:00.000Z"); // PST
    expect(at("2026-07-03", "21:15").toISOString()).toBe("2026-07-04T04:15:00.000Z"); // PDT
  });

  it("starts a print that ends before 9:15 pm", () => {
    const r = checkWindow(3 * 3600, at("2026-12-03", "14:00"), rules);
    expect(r.ok).toBe(true);
  });

  it("holds a print that would still be running at 9:15 pm until tomorrow morning", () => {
    const r = checkWindow(2 * 3600, at("2026-12-03", "19:30"), rules);
    expect(r.ok).toBe(false);
    if (!r.ok && r.reason === "too-late") expect(r.startAt.toISOString()).toBe(at("2026-12-04", "07:00").toISOString());
    else throw new Error("expected too-late");
  });

  it("counts the buffer: 7:00 pm + 2 h 10 min ends at 9:10 (ok), + 2 h 6 min plus buffer is not", () => {
    expect(checkWindow(2 * 3600 - 10 * 60 + 5 * 60, at("2026-12-03", "19:00"), rules).ok).toBe(true);
    expect(checkWindow(2 * 3600 + 6 * 60, at("2026-12-03", "19:00"), rules).ok).toBe(false);
  });

  it("waits for 7 am in the early morning", () => {
    const r = checkWindow(3600, at("2026-12-03", "05:00"), rules);
    expect(!r.ok && r.reason).toBe("too-early");
  });

  it("uses the shop's own times: 7:30 on weekdays, 9:00 on weekends", () => {
    const start = (date: string) => {
      const r = checkWindow(3600, at(date, "06:00"));
      return !r.ok && r.reason === "too-early" ? r.startAt.toISOString() : null;
    };
    expect(start("2026-12-04")).toBe(at("2026-12-04", "07:30").toISOString()); // Friday
    expect(start("2026-12-05")).toBe(at("2026-12-05", "09:00").toISOString()); // Saturday
    expect(start("2026-12-06")).toBe(at("2026-12-06", "09:00").toISOString()); // Sunday
    expect(start("2026-12-07")).toBe(at("2026-12-07", "07:30").toISOString()); // Monday
  });

  it("starts at 8 am on weekends: Friday evening's held print waits for Saturday 8:00", () => {
    const weekend = { ...rules, weekendStart: "08:00" };
    const r = checkWindow(2 * 3600, at("2026-12-04", "19:30"), weekend);
    if (!r.ok && r.reason === "too-late") expect(r.startAt.toISOString()).toBe(at("2026-12-05", "08:00").toISOString());
    else throw new Error("expected too-late");
    expect(!checkWindow(3600, at("2026-12-05", "07:30"), weekend).ok).toBe(true);
    expect(checkWindow(3600, at("2026-12-07", "07:30"), weekend).ok).toBe(true);
  });

  it("refuses a print longer than the whole day's window", () => {
    const r = checkWindow(15 * 3600, at("2026-12-03", "07:00"), rules);
    expect(!r.ok && r.reason).toBe("too-long");
  });
});

describe("reading sliced files", () => {
  it("reads the time, weight and filaments of plate 1", () => {
    const info = `<?xml version="1.0"?><config><plate><metadata key="index" value="1"/><metadata key="prediction" value="4321"/><metadata key="weight" value="12.50"/><filament id="1" type="PLA" color="#1F5FA8" used_m="4" used_g="12.5"/></plate></config>`;
    const file = zipSync({ "Metadata/slice_info.config": strToU8(info), "Metadata/plate_1.gcode": strToU8("G28\n") });
    const { plates } = readSliced(file);
    expect(plates).toEqual([{ index: 1, seconds: 4321, grams: 12.5, filaments: [{ id: 1, type: "PLA", color: "#1F5FA8", grams: 12.5 }] }]);
  });

  it("rejects a model that was never sliced", () => {
    const file = zipSync({ "3D/3dmodel.model": strToU8("<model/>") });
    expect(() => readSliced(file)).toThrow(NotSlicedError);
    expect(() => readSliced(new Uint8Array([1, 2, 3]))).toThrow(NotSlicedError);
  });

  it("only takes files made for the A1 Mini, all on its plate", () => {
    const made = (gcode: string, outside = "false") => zipSync({ "Metadata/slice_info.config": strToU8(`<config><plate><metadata key="index" value="1"/><metadata key="outside" value="${outside}"/></plate></config>`), "Metadata/plate_1.gcode": strToU8(gcode) });
    expect(readSliced(made("; printer_model = Bambu Lab A1 mini\nG28")).plates).toHaveLength(1);
    for (const other of ["Bambu Lab A1", "Bambu Lab X1 Carbon", "Elegoo Centauri Carbon"]) expect(() => readSliced(made(`G28\n; printer_model = ${other}\n`)), other).toThrow(/Slice it again for the A1 Mini/);
    expect(() => readSliced(made("; printer_model = Bambu Lab A1 mini\n", "true"))).toThrow(/outside/);
  });
});

describe("out of service", () => {
  const fleet = (out: string[]) => printers.map((p) => ({ ...p, outOfService: out.includes(p.id) ? { reason: "", backOn: null } : null }));
  const small = { x: 50, y: 50, z: 50 };
  const big = { x: 220, y: 220, z: 100 };

  it("routes around a machine that's out of service", () => {
    const r = assignPrinter(small, "PLA", fleet(["a1-mini"]), 5);
    expect(r.ok && r.printer.id).toBe("centauri-carbon");
  });

  it("refuses when the only machine that fits is out", () => {
    const r = assignPrinter(big, "PLA", fleet(["centauri-carbon"]), 5);
    expect(!r.ok && r.reason).toBe("out-of-service");
  });

  it("refuses when every machine for the material is out", () => {
    const r = assignPrinter(small, "PLA", fleet(["a1-mini", "centauri-carbon"]), 5);
    expect(!r.ok && r.reason).toBe("out-of-service");
  });
});

describe("clear plate check", () => {
  const picture = (spot: boolean, brighter = 0) => {
    const w = 160, h = 90;
    const data = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const onPlate = spot && x > 70 && x < 95 && y > 55 && y < 80;
        const v = (onPlate ? 230 : 60 + ((x * 3 + y) % 20)) + brighter;
        data[i] = data[i + 1] = data[i + 2] = Math.min(255, v);
        data[i + 3] = 255;
      }
    return jpeg.encode({ data, width: w, height: h }, 90).data;
  };
  const empty = plateGrid(picture(false), DEFAULT_AREA);

  it("sees the same empty plate as clear, even when the room is brighter", () => {
    expect(changedShare(plateGrid(picture(false), DEFAULT_AREA), empty)).toBeLessThan(0.01);
    expect(changedShare(plateGrid(picture(false, 25), DEFAULT_AREA), empty)).toBeLessThan(0.01);
  });

  it("sees a print left on the plate", () => {
    expect(changedShare(plateGrid(picture(true), DEFAULT_AREA), empty)).toBeGreaterThan(0.05);
  });
});
