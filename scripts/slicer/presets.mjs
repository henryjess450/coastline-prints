// Builds the A1 Mini presets the auto-slicer uses (src/lib/bambu/slice.ts) from Orca's own
// Bambu Lab profiles, so nothing has to be exported by hand. Each preset's "inherits" chain is
// merged into one self-contained file. The installed app packs its profiles in a .opc file that
// isn't readable, so this reads them from Orca's source for the same version:
//   git clone --depth 1 --filter=blob:none --sparse -b v2.5.2 https://github.com/OrcaSlicer/OrcaSlicer.git orca
//   (cd orca && git sparse-checkout set resources/profiles/BBL)
//   node scripts/slicer/presets.mjs orca/resources/profiles/BBL slicer/presets
import { readdirSync, readFileSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import path from "node:path";

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error("usage: presets.mjs <BBL profiles dir> <out dir>");

const byName = new Map();
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (f.endsWith(".json")) {
      try {
        const j = JSON.parse(readFileSync(p, "utf8"));
        if (j.name && j.type) byName.set(j.name, j);
      } catch {
        /* not a preset */
      }
    }
  }
};
walk(src);

function flat(name, seen = []) {
  const j = byName.get(name);
  if (!j) throw new Error(`No preset named "${name}" (from ${seen.join(" → ") || "the list below"})`);
  const base = j.inherits ? flat(j.inherits, [...seen, name]) : {};
  // Bambu printers keep their own start, end and filament-change G-code in separate files that
  // "include" names. Without them you get the generic ones: wrong for the A1 Mini (no AMS load, a
  // purge line past the plate's edge, and a full calibration before every print).
  const parts = [j.include ?? []].flat().map((n) => {
    const part = { ...flat(n, [...seen, name]) };
    for (const k of ["name", "type", "from", "instantiation", "setting_id"]) delete part[k];
    return part;
  });
  return Object.assign({}, base, ...parts, j);
}

/** The first preset whose name matches, so small renames between Orca versions don't break the build. */
function find(type, ...patterns) {
  for (const re of patterns) {
    const hit = [...byName.values()].find((j) => j.type === type && j.instantiation !== "false" && re.test(j.name));
    if (hit) return hit.name;
  }
  const near = [...byName.values()].filter((j) => j.type === type && /A1 ?mini|A1M/i.test(j.name)).map((j) => j.name);
  throw new Error(`No ${type} preset matching ${patterns.join(" or ")}. A1 mini ones: ${near.join(" | ") || "none"}`);
}

function write(file, name, extra = {}) {
  const j = { ...flat(name), ...extra };
  delete j.inherits;
  delete j.include;
  j.from = "User";
  j.is_custom_defined = "0";
  writeFileSync(path.join(out, file), JSON.stringify(j, null, 2));
  console.log(`${file.padEnd(22)} ${name}`);
}

mkdirSync(out, { recursive: true });
const machine = find("machine", /^Bambu Lab A1 mini 0\.4 nozzle$/);
// Bambu draws the purge line at Y-2.5, on the plate's front lip and outside the print area. Draw it on the
// plate, unless the model (or its brim) comes that far forward: the line is about 4 mm wide.
const LINE = "G0 X68 Y-2.5 F30000";
const start = flat(machine).machine_start_gcode;
if (start.split(LINE).length !== 2) throw new Error("Bambu's purge line moved. Check machine_start_gcode and update LINE.");
write("machine.json", machine, { machine_start_gcode: start.replace(LINE, "G0 X68 Y{if first_layer_print_min[1] > 7}3{else}-2.5{endif} F30000") });
// The plate the A1 Mini comes with. Orca assumes a Cool Plate otherwise: a 35° bed PLA won't stick to, and no PETG at all.
const plate = { curr_bed_type: "Textured PEI Plate" };
// Qualities from config/pricing.ts.
write("process-draft.json", find("process", /^0\.28mm Extra Draft @BBL A1M$/, /^0\.28mm .*@BBL A1M$/), plate);
write("process-standard.json", find("process", /^0\.20mm Standard @BBL A1M$/, /^0\.20mm .*@BBL A1M$/), plate);
write("process.json", find("process", /^0\.20mm Standard @BBL A1M$/, /^0\.20mm .*@BBL A1M$/), plate);
write("process-fine.json", find("process", /^0\.12mm Fine @BBL A1M$/, /^0\.12mm .*@BBL A1M$/), plate);
// Materials the A1 Mini runs (config/printers.ts).
write("filament-PLA.json", find("filament", /^Bambu PLA Basic @BBL A1M$/, /^Bambu PLA Basic @BBL A1M/, /^Generic PLA @BBL A1M/));
write("filament-PETG.json", find("filament", /^Bambu PETG HF @BBL A1M$/, /^Bambu PETG Basic @BBL A1M/, /^Generic PETG @BBL A1M/, /^Generic PETG.*@BBL A1M/));
