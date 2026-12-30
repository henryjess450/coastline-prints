import "server-only";
import tls from "node:tls";
import { cameraLogin } from "./camera";
import { bambuSettings } from "./printer";

/*
 * The camera, watched. One connection per printer however many people look,
 * opened when someone asks and closed 10 seconds after the last one stops.
 * The A1 Mini sends a new photo about every 2.5 seconds; it can't go faster.
 */

export type Photo = { id: number; jpg: Buffer };
type Watch = { photo: Photo | null; asked: number; open: boolean; retryAt: number };
const g = globalThis as unknown as { __cameras?: Map<string, Watch> };
const cameras: Map<string, Watch> = (g.__cameras ??= new Map());
const IDLE_MS = 10_000;

function open(printerId: string, w: Watch) {
  const s = bambuSettings(printerId);
  if (!s) return;
  w.open = true;
  let buf = Buffer.alloc(0);
  const sock = tls.connect({ host: s.host, port: 6000, rejectUnauthorized: false }, () => sock.write(cameraLogin(s.code)));
  sock.setTimeout(15_000, () => sock.destroy());
  const idle = setInterval(() => Date.now() - w.asked > IDLE_MS && sock.destroy(), 2000);
  sock.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 16) {
      const size = buf.readUInt32LE(0);
      if (size <= 0 || size > 5_000_000) return void sock.destroy();
      if (buf.length < 16 + size) return;
      const jpg = Buffer.from(buf.subarray(16, 16 + size));
      buf = buf.subarray(16 + size);
      if (jpg[0] === 0xff && jpg[1] === 0xd8) w.photo = { id: Date.now(), jpg };
    }
  });
  sock.on("error", () => {});
  sock.on("close", () => {
    clearInterval(idle);
    w.open = false;
    w.photo = null; // never show an old one as if it were now
    w.retryAt = Date.now() + 2000;
  });
}

/** The newest photo, or null while the first one is on its way. */
export function livePhoto(printerId: string): Photo | null {
  let w = cameras.get(printerId);
  if (!w) cameras.set(printerId, (w = { photo: null, asked: 0, open: false, retryAt: 0 }));
  w.asked = Date.now();
  if (!w.open && w.asked >= w.retryAt) open(printerId, w);
  return w.photo;
}
