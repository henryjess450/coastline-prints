import { strFromU8, unzipSync } from "fflate";

/** What a sliced Bambu/Orca file (.gcode.3mf) says about one plate. */
export type SlicedPlate = {
  index: number;
  /** The slicer's print-time estimate. */
  seconds: number;
  grams: number;
  /** The filaments this plate uses, in the file's own numbering (1-based id). */
  filaments: { id: number; type: string; color: string; grams: number }[];
};

export class NotSlicedError extends Error {}

/** The printer the G-code says it was made for ("Bambu Lab A1 mini"), or null if it doesn't say. */
function madeFor(gcode: Uint8Array) {
  const b = Buffer.from(gcode.buffer, gcode.byteOffset, gcode.byteLength);
  const key = "; printer_model = ";
  const at = b.indexOf(key);
  return at < 0 ? null : b.toString("utf8", at + key.length, at + key.length + 80).split(/\r?\n/)[0].trim() || null;
}

/**
 * Reads Metadata/slice_info.config from a .gcode.3mf. Throws NotSlicedError
 * for a plain model (an STL or a 3MF that was never sliced), and for one made
 * for another printer or hanging off the plate: every connected print goes to
 * the A1 Mini, and G-code for a bigger machine would run its head into the frame.
 */
export function readSliced(bytes: Uint8Array): { plates: SlicedPlate[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === "Metadata/slice_info.config" || /^Metadata\/plate_\d+\.gcode$/.test(f.name) });
  } catch {
    throw new NotSlicedError("That isn't a sliced .gcode.3mf file.");
  }
  const gcodes = Object.keys(files).filter((n) => n.endsWith(".gcode"));
  if (!gcodes.length) throw new NotSlicedError("That file has no G-code in it. Slice it in Bambu Studio or OrcaSlicer, then export \"Plate Sliced File\" (.gcode.3mf).");
  for (const n of gcodes) {
    const model = madeFor(files[n]);
    if (model && !/\bA1\s*mini\b/i.test(model)) throw new NotSlicedError(`That file was sliced for the ${model}. Slice it again for the A1 Mini.`);
  }
  const xml = files["Metadata/slice_info.config"] ? strFromU8(files["Metadata/slice_info.config"]) : "";
  const plates: SlicedPlate[] = [];
  const outside = new Set<number>();
  for (const block of xml.match(/<plate>[\s\S]*?<\/plate>/g) ?? []) {
    const meta = (k: string) => block.match(new RegExp(`<metadata key="${k}" value="([^"]*)"`))?.[1];
    const filaments = [...block.matchAll(/<filament ([^>]*)\/>/g)].map((m) => {
      const a = (k: string) => m[1].match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? "";
      return { id: Number(a("id")), type: a("type") || "PLA", color: (a("color") || "#888888").toUpperCase(), grams: Number(a("used_g")) || 0 };
    });
    if (meta("outside") === "true") outside.add(Number(meta("index") ?? plates.length + 1));
    plates.push({ index: Number(meta("index") ?? plates.length + 1), seconds: Number(meta("prediction") ?? 0), grams: Number(meta("weight") ?? 0), filaments });
  }
  // Only plates that were actually sliced (have G-code).
  const sliced = plates.filter((p) => files[`Metadata/plate_${p.index}.gcode`]);
  if (sliced.some((p) => outside.has(p.index))) throw new NotSlicedError("Part of that print is outside the A1 Mini's plate. Move it or make it smaller, then slice it again.");
  if (sliced.length) return { plates: sliced };
  // Old files without slice info: one plate per G-code, times unknown.
  return { plates: gcodes.map((n) => ({ index: Number(n.match(/plate_(\d+)/)![1]), seconds: 0, grams: 0, filaments: [] })) };
}
