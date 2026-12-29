import "server-only";
import { strFromU8, unzipSync } from "fflate";
import { materials, type MaterialId } from "@config/materials";
import { onDemand, printers, SAFETY_MARGIN_MM } from "@config/printers";
import { logError } from "@/lib/api";
import { approveJob, attachFile, declineJob, type JobFilament } from "@/lib/bambu/jobs";
import { isIdle, printerLive } from "@/lib/bambu/printer";
import { placedStl, sliceItem, slicerReady } from "@/lib/bambu/slice";
import { durationLabel, whenLabel } from "@/lib/bambu/window";
import { db } from "@/lib/db";
import { isZip } from "@/lib/model/threemf";
import { parse3mf } from "@/lib/model/threemf";
import { parseStl } from "@/lib/stl/parse";
import { isOutOfService } from "@/lib/printers/service";
import { usableVolume } from "@/lib/printers/fit";
import type { ModelFile } from "./links";

const PRINTER = onDemand.printerId;
const SOURCE = "luca";
const OPEN = ["PREPARING", "READY", "WAITING", "STARTING", "PRINTING"];

/** Something to tell Luca, in plain words. */
export class LucaError extends Error {}

// ── Colours ──────────────────────────────────────────────────────────────

/** What we slice for a spool, or null if the A1 Mini has no preset for it. */
export function materialOf(type: string): MaterialId | null {
  if (/^PLA(?!-CF)/i.test(type)) return "PLA";
  if (/^PETG(?!-CF)/i.test(type)) return "PETG";
  return null;
}

const NAMES: [string, string][] = [["#000000", "Black"], ["#ffffff", "White"], ["#808080", "Grey"], ["#c0c0c0", "Silver"], ["#d02020", "Red"], ["#f27a1a", "Orange"], ["#f5d020", "Yellow"], ["#2e9e4b", "Green"], ["#a5d610", "Lime"], ["#22c1c3", "Teal"], ["#7cc4f0", "Light blue"], ["#1f55c8", "Blue"], ["#1b2a5e", "Navy"], ["#7b3fb8", "Purple"], ["#c9a7eb", "Lilac"], ["#e2479a", "Pink"], ["#f7b6d2", "Light pink"], ["#7a4a28", "Brown"], ["#e8dcc0", "Beige"], ["#d4a72c", "Gold"]];
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const far = (a: string, b: string) => rgb(a).reduce((n, v, i) => n + (v - rgb(b)[i]) ** 2, 0);

/** The shop's own name for a colour when it's a match, else the nearest everyday one. */
export function colourName(hex: string, type: string) {
  const own = materials.find((m) => m.id === materialOf(type))?.colors.find((c) => far(c.hex, hex) < 60);
  return own?.name ?? [...NAMES].sort((a, b) => far(a[0], hex) - far(b[0], hex))[0][1];
}

// ── A file → something to slice ──────────────────────────────────────────

const clean = (n: string) => n.split("/").pop()!.replace(/\.(stl|3mf|zip)$/i, "").replace(/[\u0000-\u001f<>]/g, "").trim();

/** Models inside a plain .zip (what Printables and others give you), or the file itself. */
export function modelsIn(file: ModelFile): ModelFile[] {
  if (!isZip(file.bytes)) return [file];
  let total = 0;
  let isModel = false;
  let found: Record<string, Uint8Array>;
  try {
    found = unzipSync(file.bytes, {
      filter: (f) => {
        if (/^3D\/.+\.model$/i.test(f.name)) isModel = true;
        if (isModel || !/\.(stl|3mf)$/i.test(f.name) || /(^|\/)(__MACOSX|\.)/.test(f.name)) return false;
        total += f.originalSize;
        if (total > 300_000_000) throw new LucaError("That zip is too big. Unzip it and drop in just the file you want.");
        return true;
      },
    });
  } catch (err) {
    if (err instanceof LucaError) throw err;
    throw new LucaError("That file is damaged and couldn't be opened.");
  }
  if (isModel) return [file];
  const list = Object.entries(found).map(([name, bytes]) => ({ name, bytes }));
  if (!list.length) throw new LucaError("There's no STL or 3MF in that zip.");
  return list;
}

/** What a Bambu/Orca project says about itself: how many plates, and whether its maker turned supports on. */
export function projectInfo(bytes: Uint8Array) {
  if (!isZip(bytes)) return { plates: 1, supports: false };
  const files = unzipSync(bytes, { filter: (f) => /^Metadata\/(model_settings|project_settings)\.config$/.test(f.name) && f.originalSize < 50_000_000 });
  const plates = files["Metadata/model_settings.config"] ? (strFromU8(files["Metadata/model_settings.config"]).match(/<plate>/g)?.length ?? 1) : 1;
  let supports = false;
  try {
    supports = String((JSON.parse(strFromU8(files["Metadata/project_settings.config"])) as { enable_support?: unknown }).enable_support) === "1";
  } catch {
    /* not a Bambu project */
  }
  return { plates: Math.max(1, plates), supports };
}

function sizeOf(p: Float32Array) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const a = i % 3;
    if (p[i] < lo[a]) lo[a] = p[i];
    if (p[i] > hi[a]) hi[a] = p[i];
  }
  return { x: hi[0] - lo[0], y: hi[1] - lo[1], z: hi[2] - lo[2] };
}

export type PrepareOpts = { slot: number; pick?: string; plate?: number; scale: number; supports: boolean | null };
export type Prepared = { jobId: string } | { choose: "file"; options: string[] } | { choose: "plate"; options: number[] };

/** Checks the file, then slices it in the background. If it holds several models or plates, asks which. */
export async function prepare(file: ModelFile, o: PrepareOpts): Promise<Prepared> {
  if (!slicerReady()) throw new LucaError("The slicer isn't running on the server right now.");
  const material = await spoolMaterial(o.slot);
  const models = modelsIn(file);
  const chosen = models.length === 1 ? models[0] : models.find((m) => m.name === o.pick);
  if (!chosen) return { choose: "file", options: models.map((m) => m.name).slice(0, 60) };
  const info = projectInfo(chosen.bytes);
  if (info.plates > 1 && !o.plate) return { choose: "plate", options: Array.from({ length: Math.min(info.plates, 36) }, (_, i) => i + 1) };

  let positions: Float32Array;
  try {
    // One colour per print, so any painted colours in the file are left out.
    positions = isZip(chosen.bytes) ? parse3mf(chosen.bytes, o.plate ?? 1).positions : parseStl(chosen.bytes).positions;
  } catch (err) {
    throw new LucaError(err instanceof Error ? err.message : "That file couldn't be read.");
  }
  const scale = o.scale / 100;
  const size = sizeOf(positions);
  const room = usableVolume(printers.find((p) => p.id === PRINTER)!, SAFETY_MARGIN_MM);
  const most = Math.min(room.x / size.x, room.y / size.y, room.z / size.z);
  if (!(most > 0) || !Number.isFinite(most)) throw new LucaError("That model is empty or flat.");
  if (scale > most + 1e-6) throw new LucaError(`Too big for the printer at ${o.scale}%. The most that fits is ${Math.floor(most * 100)}%.`);

  if ((await db.machineJob.count({ where: { source: SOURCE, status: { in: ["PREPARING", "READY", "WAITING"] } } })) >= 5) throw new LucaError("You have 5 prints lined up already. Remove one first.");
  if (await db.machineJob.findFirst({ where: { source: SOURCE, status: "PREPARING", createdAt: { gte: new Date(Date.now() - STUCK_MS) } } })) throw new LucaError("Still slicing the last one. Give it a minute.");
  const title = `Luca: ${clean(chosen.name) || clean(file.name) || "print"}${info.plates > 1 ? ` (plate ${o.plate})` : ""}`.slice(0, 60);
  const job = await db.machineJob.create({ data: { printerId: PRINTER, title, source: SOURCE, status: "PREPARING" } });

  const same = { unitFactor: 1, scaleX: scale, scaleY: scale, scaleZ: scale, orientation: 0 };
  const stl = placedStl(positions, same);
  void sliceItem(stl, { ...same, scaleX: 1, scaleY: 1, scaleZ: 1, fileName: title, quantity: 1, material, quality: "standard", supports: o.supports ?? info.supports })
    .then(async (bytes) => {
      const data = await attachFile(job.id, bytes);
      await db.machineJob.updateMany({ where: { id: job.id, status: "PREPARING" }, data: { ...data, status: "READY" } });
    })
    .catch(async (err) => {
      logError("luca:slice", err);
      await db.machineJob.update({ where: { id: job.id }, data: { status: "FAILED", error: "OrcaSlicer couldn't slice this one. Try another file, or a different size." } });
    })
    .catch((err) => logError("luca:save", err));
  return { jobId: job.id };
}

const STUCK_MS = 12 * 60_000;

async function spool(slot: number) {
  const live = await printerLive(PRINTER);
  if (!live.online) throw new LucaError("The printer is off or offline right now.");
  const s = live.slots.find((x) => x.index === slot && !x.empty);
  if (!s) throw new LucaError("That colour isn't loaded any more. Pick another.");
  return s;
}

async function spoolMaterial(slot: number) {
  const m = materialOf((await spool(slot)).type);
  if (!m) throw new LucaError("That spool's material can't be printed from here. Pick a PLA or PETG one.");
  return m;
}

// ── Print / remove ───────────────────────────────────────────────────────

const mine = (id: string) => db.machineJob.findFirst({ where: { id, source: SOURCE } });

/** Yes, print it in this colour. Same rules as an order: clear plate, free printer, done by the cutoff. */
export async function printIt(jobId: string, slot: number, color: string | null) {
  const job = await mine(jobId);
  if (!job || job.status !== "READY") throw new LucaError("That print isn't ready.");
  if (await isOutOfService(PRINTER)) throw new LucaError("The printer is out of service right now.");
  const s = await spool(slot);
  if (s.color !== color) throw new LucaError("The spools just changed. Check the colour and press print again.");
  const slicedFor = (JSON.parse(job.filaments) as JobFilament[])[0]?.type;
  if (slicedFor && materialOf(slicedFor) !== materialOf(s.type)) throw new LucaError(`This was sliced for ${slicedFor}, and that spool is ${s.type}. Pick a ${slicedFor} colour, or add the model again.`);
  const r = await approveJob(jobId, [slot]);
  if (!r.ok) throw new LucaError(r.error);
}

export async function removeIt(jobId: string) {
  if (!(await mine(jobId)) || !(await declineJob(jobId))) throw new LucaError("That print can't be removed now.");
}

// ── What the page shows ──────────────────────────────────────────────────

export type LucaStatus = Awaited<ReturnType<typeof lucaStatus>>;

export async function lucaStatus() {
  // A restart mid-slice leaves a job behind.
  await db.machineJob.updateMany({ where: { source: SOURCE, status: "PREPARING", createdAt: { lt: new Date(Date.now() - STUCK_MS) } }, data: { status: "FAILED", error: "Slicing took too long. Try again." } });
  const [live, out, jobs] = await Promise.all([
    printerLive(PRINTER),
    isOutOfService(PRINTER),
    db.machineJob.findMany({ where: { source: SOURCE, OR: [{ status: { in: OPEN } }, { status: { in: ["DONE", "FAILED", "CANCELLED"] }, updatedAt: { gte: new Date(Date.now() - 3 * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 12 }),
  ]);
  const busy = live.online && !isIdle(live);
  return {
    printer: !live.online ? ("offline" as const) : out ? ("out" as const) : busy ? ("busy" as const) : ("free" as const),
    // Not whose print it is or what: that could be a customer's.
    remainingMin: busy ? live.remainingMin : null,
    slots: live.online ? live.slots.map((s) => ({ index: s.index, label: s.label, empty: s.empty, color: s.color, type: s.type, name: s.empty ? "Empty" : s.color ? colourName(s.color, s.type) : s.name, remain: s.remain, usable: !s.empty && !!materialOf(s.type) })) : [],
    jobs: jobs.map((j) => {
      const printing = j.status === "PRINTING";
      const later = j.startAfter && j.startAfter > new Date() ? whenLabel(j.startAfter) : null;
      const plate = j.status === "WAITING" && !!j.error;
      const text: Record<string, string> = {
        PREPARING: "Slicing…",
        READY: "Ready to print",
        WAITING: later ? `Starts ${later}` : plate ? "Waiting for the plate to be cleared" : "In line, starts when the printer is free",
        STARTING: "Sending it to the printer…",
        PRINTING: live.state === "PAUSE" ? "Paused" : "Printing",
        DONE: "Done!",
        FAILED: j.startedAt ? "The print stopped" : (j.error ?? "Didn't work"),
        CANCELLED: "Stopped",
      };
      const type = (JSON.parse(j.filaments) as JobFilament[])[0]?.type ?? null;
      const slot = j.amsMapping ? (JSON.parse(j.amsMapping) as number[])[0] : null;
      return {
        id: j.id,
        title: j.title.replace(/^Luca: /, ""),
        status: j.status,
        text: text[j.status] ?? j.status,
        time: j.printSeconds ? durationLabel(j.printSeconds) : null,
        grams: j.grams ? Math.round(j.grams) : null,
        material: type,
        color: slot === null ? null : ((j.spools ? (JSON.parse(j.spools) as ({ color: string | null } | null)[])[0]?.color : live.slots.find((s) => s.index === slot)?.color) ?? null),
        percent: printing ? Math.min(100, Math.max(0, live.percent)) : null,
        remainingMin: printing ? live.remainingMin : null,
      };
    }),
  };
}
