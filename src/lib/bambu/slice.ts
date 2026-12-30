import "server-only";
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { parseModel } from "@/lib/model/parse";
import { orientationMatrix, type OrientationIndex } from "@/lib/printers/fit";

const run = promisify(execFile);

/*
 * Auto-slicing with OrcaSlicer's command line (see PRINTING.md):
 *   SLICER_PATH      the orca-slicer program
 *   SLICER_PROFILES  a folder with your exported A1 Mini presets:
 *                    machine.json, process.json (or process-<quality id>.json),
 *                    filament-<material>.json (or filament.json)
 */

export class SlicerNotSetUp extends Error {}

export function slicerReady() {
  return !!(process.env.SLICER_PATH && process.env.SLICER_PROFILES && existsSync(process.env.SLICER_PATH));
}

const pick = (dir: string, ...names: string[]) => names.map((n) => path.join(dir, n)).find((p) => existsSync(p));

type Item = { fileName: string; quantity: number; unitFactor: number; scaleX: number; scaleY: number; scaleZ: number; orientation: number; material: string; quality: string; supports?: boolean };

/** Slices one order line (all its copies on one plate) and returns the .gcode.3mf bytes. */
export async function sliceItem(model: Uint8Array, item: Item, onPart?: (part: number) => void): Promise<Uint8Array> {
  if (!slicerReady()) throw new SlicerNotSetUp("No slicer is set up on the server, so slice this one yourself and upload it.");
  const dir = process.env.SLICER_PROFILES!;
  const machine = pick(dir, "machine.json");
  const process_ = pick(dir, `process-${item.quality}.json`, "process.json");
  const filament = pick(dir, `filament-${item.material}.json`, `filament-${item.material.toLowerCase()}.json`, "filament.json");
  if (!machine || !process_ || !filament) throw new SlicerNotSetUp(`The slicer presets folder is missing ${!machine ? "machine.json" : !process_ ? "process.json" : `filament-${item.material}.json`}.`);

  const work = await mkdtemp(path.join(tmpdir(), "slice-"));
  const progress = onPart ? watchProgress(path.join(work, "progress"), onPart) : null;
  try {
    const parsed = parseModel(model);
    if (parsed.colors) throw new SlicerNotSetUp("Multicolour files need their colours set up in the slicer, so slice this one yourself and upload it.");
    const input = path.join(work, "model.stl");
    await writeFile(input, placedStl(parsed.positions, item));
    const out = path.join(work, "plate.gcode.3mf");
    let settings = process_;
    if (item.supports) {
      // The presets leave supports off; this one print wants them.
      settings = path.join(work, "process.json");
      await writeFile(settings, JSON.stringify({ ...JSON.parse(await readFile(process_, "utf8")), enable_support: "1" }));
    }
    const copies = Array.from({ length: Math.max(1, item.quantity) }, () => input);
    await run(
      process.env.SLICER_PATH!,
      // --export-3mf is a name inside --outputdir. Orca writes logs and settings to the working
      // folder and HOME, so both point at the scratch folder (the app's own folders are read-only).
      ["--arrange", "1", "--orient", "0", "--slice", "1", ...(progress ? ["--pipe", progress.pipe] : []), "--load-settings", `${machine};${settings}`, "--load-filaments", filament, "--outputdir", work, "--export-3mf", path.basename(out), ...copies],
      { timeout: 10 * 60_000, maxBuffer: 20 * 1024 * 1024, cwd: work, env: { ...process.env, HOME: work, XDG_RUNTIME_DIR: work } },
    ).catch((err: Error & { stderr?: string }) => {
      throw new Error(`The slicer stopped: ${(err.stderr || err.message).trim().split("\n").slice(-3).join(" ")}`.slice(0, 500));
    });
    if (!existsSync(out)) throw new Error("The slicer finished but didn't write a file (it may not fit on one plate).");
    return new Uint8Array(await readFile(out));
  } finally {
    progress?.stop();
    await rm(work, { recursive: true, force: true });
  }
}

/** Orca writes {"total_percent": 34, ...} to a named pipe as it goes. Without mkfifo there's just no percentage. */
function watchProgress(pipe: string, onPart: (part: number) => void) {
  try {
    execFileSync("mkfifo", [pipe], { stdio: "ignore" });
  } catch {
    return null;
  }
  const reader = spawn("cat", [pipe], { stdio: ["ignore", "pipe", "ignore"] });
  reader.on("error", () => {});
  reader.stdout.on("data", (d: Buffer) => {
    const last = [...d.toString().matchAll(/"total_percent":\s*(\d+)/g)].pop();
    if (last) onPart(Number(last[1]) / 100);
  });
  return { pipe, stop: () => void reader.kill() };
}

/** The customer's model at their size and orientation, as a binary STL (millimetres). */
export function placedStl(positions: Float32Array, item: Pick<Item, "unitFactor" | "scaleX" | "scaleY" | "scaleZ" | "orientation">): Uint8Array {
  const m = orientationMatrix(item.orientation as OrientationIndex);
  const k = [item.scaleX * item.unitFactor, item.scaleY * item.unitFactor, item.scaleZ * item.unitFactor];
  const tris = positions.length / 9;
  const buf = new ArrayBuffer(84 + tris * 50);
  const view = new DataView(buf);
  view.setUint32(80, tris, true);
  let o = 84;
  for (let t = 0; t < tris; t++) {
    o += 12; // normal: slicers recompute it
    for (let v = 0; v < 3; v++) {
      const i = t * 9 + v * 3;
      const x = positions[i] * k[0], y = positions[i + 1] * k[1], z = positions[i + 2] * k[2];
      for (let r = 0; r < 3; r++) view.setFloat32(o + r * 4, m[r * 3] * x + m[r * 3 + 1] * y + m[r * 3 + 2] * z, true);
      o += 12;
    }
    o += 2;
  }
  return new Uint8Array(buf);
}
