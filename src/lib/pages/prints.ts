import "server-only";
import { strFromU8, unzipSync } from "fflate";
import { materials, type MaterialId } from "@config/materials";
import { onDemand, printers, SAFETY_MARGIN_MM } from "@config/printers";
import { logError } from "@/lib/api";
import type { PrintPage } from "@/generated/prisma/client";
import { approveJob, attachFile, declineJob, pageWho, printerFileName, type JobFilament } from "@/lib/bambu/jobs";
import { pictureIn, saveJobPhoto } from "@/lib/bambu/job-photo";
import { isIdle, printerLive, sentSoFar } from "@/lib/bambu/printer";
import { placedStl, sliceColours, sliceItem, slicerReady } from "@/lib/bambu/slice";
import { queueForecast, type Forecast } from "@/lib/bambu/queue";
import { durationLabel, whenLabel } from "@/lib/bambu/window";
import { pushOwner } from "@/lib/notify/push";
import { db } from "@/lib/db";
import { coloursUsed, multicolour, recolour } from "@/lib/model/recolour";
import { isZip, parse3mf, type Parsed3mf } from "@/lib/model/threemf";
import { parseStl } from "@/lib/stl/parse";
import { isOutOfService } from "@/lib/printers/service";
import { usableVolume } from "@/lib/printers/fit";
import { watchToken } from "./auth";
import { previewMesh, type PreviewMesh } from "./mesh";
import { wishesOf } from "./wishes";
import { askableColours, askedColours } from "./colours";
import { overLimit, usage, withTurn } from "./limits";
import type { ModelFile } from "./links";
import type { Report } from "./runs";

const PRINTER = onDemand.printerId;
const SOURCE = "page";
const OPEN = ["PREPARING", "READY", "WAITING", "STARTING", "PRINTING"];

/** Something to tell the person using the page, in plain words. */
export class PageError extends Error {}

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
        if (total > 300_000_000) throw new PageError("That zip is too big. Unzip it and drop in just the file you want.");
        return true;
      },
    });
  } catch (err) {
    if (err instanceof PageError) throw err;
    throw new PageError("That file is damaged and couldn't be opened.");
  }
  if (isModel) return [file];
  const list = Object.entries(found).map(([name, bytes]) => ({ name, bytes }));
  if (!list.length) throw new PageError("There's no STL or 3MF in that zip.");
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

export type PrepareOpts = { /** Just show it in 3D, don't print it yet. */ look?: boolean; slot: number; color: string | null; pick?: string; plate?: number; scale: number; supports: boolean | null; /** Which spool each of the file's colours prints in, or "one" for all of it in `slot`. */ colours?: "one" | Record<string, SpoolPick> };
type SpoolPick = { slot: number; color: string | null };
/** One of the colours in a file: its number there, what it looks like, and how much of the surface it covers. */
export type FileColour = { n: number; hex: string | null; name: string; share: number };
/** What we went with by ourselves, and how to pick something else: another version of the listing, or another file in the zip. */
export type Instead = { using: string; version?: string; files?: string[] };
export type Prepared = { jobId: string } | ({ instead?: Instead } & ({ choose: "colours"; options: FileColour[]; mesh: PreviewMesh } | { choose: "look"; mesh: PreviewMesh } | { choose: "file"; options: string[] } | { choose: "plate"; options: number[] }));

/**
 * Checks the file, then in the background slices it and sends it to the
 * printer, telling `report` how it's going. If the file holds several models
 * or plates, asks which first.
 */
export async function prepare(page: PrintPage, file: ModelFile, o: PrepareOpts, report: Report = () => {}): Promise<Prepared> {
  const over = await overLimit(page);
  if (over) throw new PageError(over);
  if (!slicerReady()) throw new PageError("The slicer isn't running on the server right now.");
  const material = await spoolMaterial(o.slot);
  const models = modelsIn(file);
  // 3MFs first: they know their colours, plates and supports. One in several colours is used unless you pick another.
  models.sort((a, b) => Number(isZip(b.bytes)) - Number(isZip(a.bytes)));
  const files = models.map((m) => m.name).slice(0, 60);
  let chosen = models.length === 1 ? models[0] : models.find((m) => m.name === o.pick);
  let instead: Instead | undefined = file.swapped && { using: file.swapped.using, version: file.swapped.usual };
  if (!chosen && !o.pick) {
    chosen = models.slice(0, 6).find((m) => isZip(m.bytes) && multicolour(m.bytes));
    if (chosen) instead = { using: chosen.name.split("/").pop()!, files };
  }
  if (!chosen) return { choose: "file", options: files };
  const info = projectInfo(chosen.bytes);
  if (info.plates > 1 && !o.plate) return { choose: "plate", instead, options: Array.from({ length: Math.min(info.plates, 36) }, (_, i) => i + 1) };

  let positions: Float32Array;
  let project: Parsed3mf | null = null;
  try {
    project = isZip(chosen.bytes) ? parse3mf(chosen.bytes, o.plate ?? 1) : null;
    positions = project ? project.positions : parseStl(chosen.bytes).positions;
  } catch (err) {
    throw new PageError(err instanceof Error ? err.message : "That file couldn't be read.");
  }
  const scale = o.scale / 100;
  const size = sizeOf(positions);
  const room = usableVolume(printers.find((p) => p.id === PRINTER)!, SAFETY_MARGIN_MM);
  const most = Math.min(room.x / size.x, room.y / size.y, room.z / size.z);
  if (!(most > 0) || !Number.isFinite(most)) throw new PageError("That model is empty or flat.");
  if (scale > most + 1e-6) throw new PageError(`Too big for the printer at ${o.scale}%. The most that fits is ${Math.floor(most * 100)}%.`);

  const colours = project ? coloursUsed(project.parts) : [];
  if (colours.length > 1 && !o.colours) return { choose: "colours", instead, options: fileColours(project!, colours, material), mesh: previewMesh(project!) };
  if (o.look) return { choose: "look", instead, mesh: previewMesh(project ?? positions) };
  const match = colours.length > 1 && o.colours && o.colours !== "one" ? await matchSpools(project!, colours, o.colours) : null;

  if ((await db.machineJob.count({ where: { pageId: page.id, status: { in: ["PREPARING", "READY", "WAITING"] } } })) >= 5) throw new PageError("You have 5 prints lined up already. Remove one first.");
  if (await db.machineJob.findFirst({ where: { pageId: page.id, status: "PREPARING", createdAt: { gte: new Date(Date.now() - STUCK_MS) } } })) throw new PageError("Still slicing the last one. Give it a minute.");
  const title = `${page.name}: ${clean(chosen.name) || clean(file.name) || "print"}${info.plates > 1 ? ` (plate ${o.plate})` : ""}`.slice(0, 60);
  const job = await db.machineJob.create({ data: { printerId: PRINTER, title, source: SOURCE, pageId: page.id, status: "PREPARING", amsMapping: match && match.spools.length > 1 ? JSON.stringify(match.spools.map((s) => s.slot)) : null } });

  const same = { unitFactor: 1, scaleX: scale, scaleY: scale, scaleZ: scale, orientation: 0 };
  const supports = o.supports ?? info.supports;
  // Every colour on the same spool is just a one-colour print.
  const one = match ? match.spools[0] : { slot: o.slot, color: o.color, material };
  const make = match && match.spools.length > 1
    ? ((model) => () => sliceColours(model, match.spools.map((s) => ({ material: s.material, color: s.color })), { quality: "standard", supports }, (part) => report("slice", part)))(recolour(project!.parts, match.to, scale, clean(chosen.name) || "print"))
    : ((stl) => () => sliceItem(stl, { ...same, scaleX: 1, scaleY: 1, scaleZ: 1, fileName: title, quantity: 1, material: one.material, quality: "standard", supports }, (part) => report("slice", part)))(placedStl(positions, same));
  void saveJobPhoto(job.id, { pictures: [file.photo, pictureIn(chosen.bytes, o.plate)], model: { positions, color: one.color } });
  report("slice", 0);
  void (async () => {
    try {
      const bytes = await make();
      await db.machineJob.updateMany({ where: { id: job.id, status: "PREPARING" }, data: { ...(await attachFile(job.id, bytes)), status: "READY" } });
    } catch (err) {
      logError("page:slice", err);
      const error = match && match.spools.length > 1 ? "OrcaSlicer couldn't slice this in several colours. They need room for a small tower next to the model, so try it smaller, or all in one colour." : "OrcaSlicer couldn't slice this one. Try another file, or a different size.";
      await db.machineJob.update({ where: { id: job.id }, data: { status: "FAILED", error } });
      return report("error", 0, error);
    }
    await sendIt(page, job.id, one.slot, one.color, report);
  })().catch((err) => {
    logError("page:run", err);
    report("error", 0, "Something went wrong. Try again.");
  });
  return { jobId: job.id };
}

/** The file's colours to choose spools for, most of it first. */
function fileColours(project: Parsed3mf, used: number[], material: string): FileColour[] {
  return used
    .map((n) => {
      const hex = project.filaments[n - 1]?.hex ?? null;
      return { n, hex, name: hex ? colourName(hex, material) : `Colour ${n}`, share: project.shares[n] ?? 0 };
    })
    .sort((a, b) => b.share - a.share);
}

/** Checks the spools picked for each colour, and numbers them for the slicer (colours on the same spool share one). */
async function matchSpools(project: Parsed3mf, used: number[], picks: Record<string, SpoolPick>) {
  const spools: { slot: number; color: string; material: MaterialId }[] = [];
  const ids = new Map<number, number>();
  for (const n of used) {
    const p = picks[n];
    if (!p) throw new PageError("Pick a spool for every colour.");
    let i = spools.findIndex((s) => s.slot === p.slot);
    if (i < 0) {
      const s = await spool(p.slot);
      if (s.color !== p.color) throw new PageError("The spools just changed. Check the colours and press print again.");
      i = spools.push({ slot: p.slot, color: s.color ?? "#888888", material: await spoolMaterial(p.slot) }) - 1;
    }
    ids.set(n, i + 1);
  }
  if (new Set(spools.map((s) => s.material)).size > 1) throw new PageError("PLA and PETG don't stick to each other. Pick spools of the same kind.");
  // A colour that's only on the inside prints in whichever covers most of the outside.
  const most = ids.get([...used].sort((a, b) => (project.shares[b] ?? 0) - (project.shares[a] ?? 0))[0])!;
  return { spools, to: (n: number) => ids.get(n) ?? most };
}

const STUCK_MS = 12 * 60_000;

async function spool(slot: number) {
  const live = await printerLive(PRINTER);
  if (!live.online) throw new PageError("The printer is off or offline right now.");
  const s = live.slots.find((x) => x.index === slot && !x.empty);
  if (!s) throw new PageError("That colour isn't loaded any more. Pick another.");
  return s;
}

async function spoolMaterial(slot: number) {
  const m = materialOf((await spool(slot)).type);
  if (!m) throw new PageError("That spool's material can't be printed from here. Pick a PLA or PETG one.");
  return m;
}

// ── Print / remove ───────────────────────────────────────────────────────

const mine = (page: PrintPage, id: string) => db.machineJob.findFirst({ where: { id, pageId: page.id } });

/** Yes, print it in this colour. Same rules as an order (clear plate, free printer, done by the cutoff), and the page's own limits. */
export async function printIt(page: PrintPage, jobId: string, slot: number, color: string | null) {
  const job = await mine(page, jobId);
  if (!job || job.status !== "READY") throw new PageError("That print isn't ready.");
  if (await isOutOfService(PRINTER)) throw new PageError("The printer is out of service right now.");
  const files = JSON.parse(job.filaments) as JobFilament[];
  if (job.amsMapping) {
    // Several colours: the spools were picked with the model, and must still be there.
    const slots = JSON.parse(job.amsMapping) as number[];
    for (const f of files) {
      const s = await spool(slots[f.id - 1]);
      if ((s.color ?? "#888888").toUpperCase() !== f.color.toUpperCase() || materialOf(s.type) !== materialOf(f.type)) throw new PageError("The spools changed since you picked them. Remove this one and add it again.");
    }
    return go(page, jobId, slots);
  }
  const s = await spool(slot);
  if (s.color !== color) throw new PageError("The spools just changed. Check the colour and press print again.");
  const slicedFor = files[0]?.type;
  if (slicedFor && materialOf(slicedFor) !== materialOf(s.type)) throw new PageError(`This was sliced for ${slicedFor}, and that spool is ${s.type}. Pick a ${slicedFor} colour, or add the model again.`);
  return go(page, jobId, [slot]);
}

async function go(page: PrintPage, jobId: string, slots: number[]) {
  const r = await withTurn(page, jobId, () => approveJob(jobId, slots));
  if ("refused" in r) throw new PageError(r.refused);
  if (!r.result.ok) throw new PageError(r.result.error);
  // Started ones tell you themselves (jobs.ts).
  const now = await mine(page, jobId);
  if (now?.status !== "WAITING") return;
  const why = now.startAfter ? `Starts ${whenLabel(now.startAfter)}.` : now.error ? "Waiting for a clear plate." : "Waiting for the printer.";
  await pushOwner({ title: `${page.name} sent a print`, body: `${(await pageWho(now))?.what ?? now.title}. ${why}`, url: "/admin/print-now", tag: `print-${jobId}` }, `push:sent:${jobId}`);
}

/** printIt with progress for the loading screen, ending in what happened. */
export async function sendIt(page: PrintPage, jobId: string, slot: number, color: string | null, report: Report) {
  report("send", 0);
  const watch = setInterval(() => {
    const part = sentSoFar(printerFileName(jobId));
    if (part !== null) report("send", part);
  }, 300);
  try {
    await printIt(page, jobId, slot, color);
    const job = await mine(page, jobId);
    if (job?.status === "FAILED") return report("error", 0, "It couldn't start on the printer. Try again in a minute.");
    const view = (await pageStatus(page)).jobs.find((j) => j.id === jobId);
    report("done", 1, job?.status === "PRINTING" ? "It's printing!" : (view?.text ?? "It's in line."), jobId);
  } catch (err) {
    if (!(err instanceof PageError)) logError("page:send", err);
    report("error", 0, err instanceof PageError ? err.message : "It couldn't get to the printer. Try again.");
  } finally {
    clearInterval(watch);
  }
}

export async function removeIt(page: PrintPage, jobId: string) {
  if (!(await mine(page, jobId)) || !(await declineJob(jobId))) throw new PageError("That print can't be removed now.");
}

// ── What the page shows ──────────────────────────────────────────────────

export type PageStatus = Awaited<ReturnType<typeof pageStatus>>;

export async function pageStatus(page: PrintPage) {
  // A restart mid-slice leaves a job behind.
  await db.machineJob.updateMany({ where: { pageId: page.id, status: "PREPARING", createdAt: { lt: new Date(Date.now() - STUCK_MS) } }, data: { status: "FAILED", error: "Slicing took too long. Try again." } });
  const [live, out, used, over, asked, wishes, jobs] = await Promise.all([
    printerLive(PRINTER),
    isOutOfService(PRINTER),
    usage(page),
    overLimit(page),
    askedColours(page.id),
    wishesOf(page.id),
    db.machineJob.findMany({ where: { pageId: page.id, OR: [{ status: { in: OPEN } }, { status: { in: ["DONE", "FAILED", "CANCELLED"] }, updatedAt: { gte: new Date(Date.now() - 3 * 86_400_000) } }] }, orderBy: { createdAt: "desc" }, take: 12 }),
  ]);
  const busy = live.online && !isIdle(live);
  const { months, ...counts } = used;
  const soon = out ? new Map() as Forecast : await queueForecast(PRINTER, live);
  const slots = live.online ? live.slots.map((s) => ({ index: s.index, label: s.label, empty: s.empty, color: s.color, type: s.type, name: s.empty ? "Empty" : s.color ? colourName(s.color, s.type) : s.name, remain: s.remain, usable: !s.empty && !!materialOf(s.type), material: materialOf(s.type) })) : [];
  return {
    ask: { asked, choices: await askableColours(slots) },
    usage: { ...counts, over, spools: months[0]?.rows ?? [] },
    wishes,
    canEmail: !!page.email,
    printer: !live.online ? ("offline" as const) : out ? ("out" as const) : busy ? ("busy" as const) : ("free" as const),
    // Not whose print it is or what: that could be a customer's.
    remainingMin: busy ? live.remainingMin : null,
    slots,
    jobs: jobs.map((j) => {
      const printing = j.status === "PRINTING";
      const guess = j.status === "WAITING" ? soon.get(j.id) : undefined;
      // The line can hold it back past its own time.
      const start = guess && j.startAfter && guess.startsAt > j.startAfter ? guess.startsAt : j.startAfter;
      const later = start && start > new Date() ? `${start === j.startAfter ? "" : "around "}${whenLabel(start)}` : null;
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
      const files = JSON.parse(j.filaments) as JobFilament[];
      const type = files[0]?.type ?? null;
      const slots = j.amsMapping ? (JSON.parse(j.amsMapping) as number[]) : [];
      // What was loaded when it started, or what's there now.
      const spools = j.spools ? (JSON.parse(j.spools) as ({ color: string | null } | null)[]) : slots.map((n) => live.slots.find((s) => s.index === n) ?? null);
      return {
        id: j.id,
        watch: ["WAITING", "STARTING", "PRINTING"].includes(j.status) ? watchToken(j.id) : null,
        title: j.title.startsWith(`${page.name}: `) ? j.title.slice(page.name.length + 2) : j.title,
        status: j.status,
        text: text[j.status] ?? j.status,
        time: j.printSeconds ? durationLabel(j.printSeconds) : null,
        grams: j.grams ? Math.round(j.grams) : null,
        material: type,
        color: spools[0]?.color ?? null,
        colors: spools.flatMap((s) => (s?.color ? [s.color] : [])),
        /** Its spools were picked with the model, so there's nothing left to choose. */
        matched: j.status === "READY" && slots.length > 1,
        percent: printing ? Math.min(100, Math.max(0, live.percent)) : null,
        remainingMin: printing ? live.remainingMin : null,
        /** When it should be done, for one that's in line. */
        doneAround: guess ? whenLabel(guess.doneAt) : null,
      };
    }),
  };
}
