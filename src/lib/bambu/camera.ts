import "server-only";
import tls from "node:tls";
import jpeg from "jpeg-js";
import { db } from "@/lib/db";
import { bambuSettings } from "./printer";

/*
 * The A1 Mini's built-in camera, and "is the build plate clear?".
 *
 * The A1/P1 camera speaks a small protocol on TLS port 6000: an 80-byte login
 * (user "bblp" + the access code), then JPEG frames, each after a 16-byte
 * header whose first 4 bytes are the frame length.
 *
 * Clear-plate check: you save one photo of the empty plate (Admin > Print now >
 * "This is the empty plate"). Before a print starts, a fresh photo is shrunk
 * to a small grey grid and compared with it, inside the plate area you marked.
 * If enough of the grid has changed, something is on the plate.
 */

/** The 80-byte hello the camera wants. */
export function cameraLogin(code: string) {
  const auth = Buffer.alloc(80);
  auth.writeUInt32LE(0x40, 0);
  auth.writeUInt32LE(0x3000, 4);
  auth.write("bblp", 16, "ascii");
  auth.write(code, 48, "ascii");
  return auth;
}

/** Grabs one JPEG from the printer's camera. */
export function snapshot(printerId: string, timeoutMs = 8000): Promise<Buffer> {
  const s = bambuSettings(printerId);
  if (!s) return Promise.reject(new Error("This printer isn't connected yet."));
  return new Promise((resolve, reject) => {
    let buf = Buffer.alloc(0);
    const sock = tls.connect({ host: s.host, port: 6000, rejectUnauthorized: false }, () => sock.write(cameraLogin(s.code)));
    const done = (err: Error | null, frame?: Buffer) => {
      clearTimeout(timer);
      sock.destroy();
      if (err) reject(err);
      else resolve(frame!);
    };
    const timer = setTimeout(() => done(new Error("The camera didn't send a picture (is LAN mode liveview on?).")), timeoutMs);
    sock.on("data", (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length < 16) return;
      const size = buf.readUInt32LE(0);
      if (size <= 0 || size > 5_000_000) return done(new Error("The camera sent something that isn't a picture."));
      if (buf.length >= 16 + size) {
        const frame = buf.subarray(16, 16 + size);
        if (frame[0] !== 0xff || frame[1] !== 0xd8) return done(new Error("The camera sent something that isn't a picture."));
        done(null, Buffer.from(frame));
      }
    });
    sock.on("error", (err) => done(err));
  });
}

// ── Comparing with the empty plate ───────────────────────────────────────

const GRID = 64;

/** The part of the picture that's the plate, as fractions of the width/height. */
export type PlateArea = { x: number; y: number; w: number; h: number };
export const DEFAULT_AREA: PlateArea = { x: 0.2, y: 0.45, w: 0.6, h: 0.5 };

/** A small grey grid of the plate area (each cell 0-255), with its average brightness taken out. */
export function plateGrid(jpg: Buffer, area: PlateArea): number[] {
  const img = jpeg.decode(jpg, { useTArray: true, formatAsRGBA: true, maxMemoryUsageInMB: 256 });
  const x0 = Math.floor(area.x * img.width), y0 = Math.floor(area.y * img.height);
  const cw = (area.w * img.width) / GRID, ch = (area.h * img.height) / GRID;
  const out: number[] = [];
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      let sum = 0, n = 0;
      // Sample a few pixels per cell (plenty for spotting a print).
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          const px = Math.min(img.width - 1, Math.floor(x0 + (gx + (sx + 0.5) / 3) * cw));
          const py = Math.min(img.height - 1, Math.floor(y0 + (gy + (sy + 0.5) / 3) * ch));
          const i = (py * img.width + px) * 4;
          sum += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
          n++;
        }
      }
      out.push(sum / n);
    }
  }
  // Lighting changes (room lights, daylight) shift everything; take the average out.
  const mean = out.reduce((a, b) => a + b, 0) / out.length;
  return out.map((v) => v - mean);
}

/** Share of grid cells that differ a lot from the empty plate (0 to 1). */
export function changedShare(now: number[], empty: number[], cellThreshold = 28) {
  let changed = 0;
  for (let i = 0; i < now.length; i++) if (Math.abs(now[i] - empty[i]) > cellThreshold) changed++;
  return changed / now.length;
}

type PlateRef = { grid: number[]; area: PlateArea; savedAt: string; tolerance: number };
const refKey = (printerId: string) => `plate-ref:${printerId}`;

export async function getPlateRef(printerId: string): Promise<PlateRef | null> {
  const row = await db.setting.findUnique({ where: { key: refKey(printerId) } });
  return row ? (JSON.parse(row.value) as PlateRef) : null;
}

/** Saves the current camera picture as "the empty plate". */
export async function savePlateRef(printerId: string, area: PlateArea = DEFAULT_AREA, tolerance = 0.03) {
  const jpg = await snapshot(printerId);
  const value = JSON.stringify({ grid: plateGrid(jpg, area), area, savedAt: new Date().toISOString(), tolerance } satisfies PlateRef);
  await db.setting.upsert({ where: { key: refKey(printerId) }, create: { key: refKey(printerId), value }, update: { value } });
}

export async function savePlateSettings(printerId: string, area: PlateArea, tolerance: number) {
  const ref = await getPlateRef(printerId);
  if (!ref) throw new Error("Save a photo of the empty plate first.");
  const value = JSON.stringify({ ...ref, area, tolerance });
  await db.setting.upsert({ where: { key: refKey(printerId) }, create: { key: refKey(printerId), value }, update: { value } });
}

export type PlateCheck =
  | { clear: true; changed: number }
  /** Something's on it, or the camera/reference isn't there: either way, don't start on its own. */
  | { clear: false; changed: number | null; reason: string };

/** Looks at the plate now. Only `clear: true` lets a print start without you. */
export async function checkPlate(printerId: string): Promise<PlateCheck> {
  const ref = await getPlateRef(printerId);
  if (!ref) return { clear: false, changed: null, reason: "No empty-plate photo saved yet, so the camera can't tell." };
  let jpg: Buffer;
  try {
    jpg = await snapshot(printerId);
  } catch (err) {
    return { clear: false, changed: null, reason: `Couldn't see the plate: ${err instanceof Error ? err.message : err}` };
  }
  const changed = changedShare(plateGrid(jpg, ref.area), ref.grid);
  return changed <= ref.tolerance ? { clear: true, changed } : { clear: false, changed, reason: `Something looks like it's on the plate (${Math.round(changed * 100)}% of it changed).` };
}
