import "server-only";
import { unzipSync } from "fflate";
import sharp, { type Sharp } from "sharp";
import { logError } from "@/lib/api";
import { db } from "@/lib/db";
import { isZip } from "@/lib/model/threemf";
import { getStorage } from "@/lib/storage";

/*
 * A picture of what each print is, for Admin > Print now: the listing's photo,
 * else one from inside the file, else the model drawn in its colour. Shrunk
 * and kept with the print, so nothing is loaded from other sites later.
 */

const SIZE = 480;

/** The best picture inside a 3MF: the designer's photos, then the slicer's picture of the plate. */
export function pictureIn(bytes: Uint8Array, plate = 1): Uint8Array | null {
  if (!isZip(bytes)) return null;
  const wants = [/^Auxiliaries\/Model Pictures\/[^/]+\.(png|jpe?g|webp)$/i, new RegExp(`^Metadata/plate_${plate}\\.png$`), /^Auxiliaries\/\.thumbnails\/thumbnail_middle\.png$/i, /^Metadata\/thumbnail\.png$/i];
  let room = 40_000_000;
  try {
    const files = unzipSync(bytes, { filter: (f) => wants.some((w) => w.test(f.name)) && f.originalSize < room && !!(room -= f.originalSize) });
    const names = Object.keys(files).sort();
    // Under 200 bytes is a blank placeholder.
    for (const w of wants) for (const n of names) if (w.test(n) && files[n].byteLength > 200) return files[n];
  } catch {
    /* no picture, then */
  }
  return null;
}

/** The model from the front corner, lit from above, as raw RGBA. */
export function drawModel(p: Float32Array, hex: string, size = SIZE): Uint8Array {
  const base = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [c, s] = [Math.cos(-0.6), Math.sin(-0.6)], [tc, ts] = [Math.cos(0.5), Math.sin(0.5)];
  // Turned a little, then looked down on: across, up, and towards you.
  const view = (i: number) => {
    const x = p[i] * c - p[i + 1] * s, y = p[i] * s + p[i + 1] * c, z = p[i + 2];
    return [x, z * tc + y * ts, z * ts - y * tc];
  };
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) {
    const v = view(i);
    for (const a of [0, 1]) {
      if (v[a] < lo[a]) lo[a] = v[a];
      if (v[a] > hi[a]) hi[a] = v[a];
    }
  }
  const k = (size * 0.84) / Math.max(hi[0] - lo[0], hi[1] - lo[1], 1e-6);
  const at = (i: number) => {
    const v = view(i);
    return [size / 2 + (v[0] - (lo[0] + hi[0]) / 2) * k, size / 2 - (v[1] - (lo[1] + hi[1]) / 2) * k, v[2] * k];
  };
  const out = new Uint8Array(size * size * 4);
  const depth = new Float32Array(size * size).fill(-Infinity);
  for (let t = 0; t + 8 < p.length; t += 9) {
    const [a, b, d] = [at(t), at(t + 3), at(t + 6)];
    const area = (b[0] - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (b[1] - a[1]);
    if (!area) continue;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    n = n.map((x) => (x / len) * (n[2] < 0 ? -1 : 1));
    const light = 0.42 + 0.58 * Math.max(0, n[0] * -0.35 + n[1] * -0.65 + n[2] * 0.67);
    // Black plastic still needs edges you can see.
    const rgb = base.map((x) => Math.min(255, (x * 0.88 + 26) * light));
    for (let y = Math.max(0, Math.ceil(Math.min(a[1], b[1], d[1]))); y <= Math.min(size - 1, Math.max(a[1], b[1], d[1])); y++)
      for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0], d[0]))); x <= Math.min(size - 1, Math.max(a[0], b[0], d[0])); x++) {
        const w1 = ((x - a[0]) * (d[1] - a[1]) - (d[0] - a[0]) * (y - a[1])) / area, w2 = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / area;
        if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
        const z = a[2] + w1 * u[2] + w2 * v[2], o = y * size + x;
        if (z <= depth[o]) continue;
        depth[o] = z;
        out.set([rgb[0], rgb[1], rgb[2], 255], o * 4);
      }
  }
  return out;
}

const shrink = (s: Sharp) => s.resize(SIZE, SIZE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#eceff2" }).webp({ quality: 82 }).toBuffer();
export const smallPhoto = (bytes: Uint8Array) => shrink(sharp(bytes, { limitInputPixels: 60_000_000 }).rotate());

export type PhotoFrom = { pictures: (Uint8Array | null | undefined)[]; model?: { positions: Float32Array; color: string | null } };

/** Keeps the first picture that opens. Never throws: a print must not fail over its photo. */
export async function saveJobPhoto(jobId: string, from: PhotoFrom) {
  try {
    let photo: Buffer | null = null;
    for (const p of from.pictures) if (p && !photo) photo = await smallPhoto(p).catch(() => null);
    if (!photo && from.model) photo = await shrink(sharp(drawModel(from.model.positions, from.model.color ?? "#8a8f98"), { raw: { width: SIZE, height: SIZE, channels: 4 } }));
    if (!photo) return;
    const photoKey = `job-photos/${jobId}.webp`;
    await getStorage().put(photoKey, new Uint8Array(photo));
    await db.machineJob.updateMany({ where: { id: jobId }, data: { photoKey } });
  } catch (err) {
    logError("machine:photo", err);
  }
}
