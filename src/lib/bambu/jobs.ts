import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { onDemand, printers } from "@config/printers";
import { logError } from "@/lib/api";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/email/data";
import { isOutOfService } from "@/lib/printers/service";
import { getStorage } from "@/lib/storage";
import { checkPlate } from "./camera";
import { isIdle, printerLive, startOnPrinter, uploadToPrinter } from "./printer";
import { readSliced, type SlicedPlate } from "./sliced";
import { sliceItem, SlicerNotSetUp } from "./slice";
import { checkWindow } from "./window";

/*
 * Prints sent to a networked printer. Each one is a MachineJob:
 *   order paid → PREPARING (slicing) → ASK (emailed you) → you pick filament and say yes
 *   → WAITING (until the printer is free and it can end by the cutoff) → STARTING → PRINTING → DONE
 * Your own uploads skip the email: READY → Go.
 */

export type JobFilament = SlicedPlate["filaments"][number];

export const ACTIVE = ["PREPARING", "ASK", "READY", "NEEDS_FILE", "WAITING", "STARTING", "PRINTING"];

const printerName = (id: string) => printers.find((p) => p.id === id)?.name ?? id;

// ── One-tap links in the "print this?" email ────────────────────────────

const key = () => createHash("sha256").update(`coastline-print:${process.env.AUTH_SECRET ?? ""}:${process.env.ADMIN_PASSWORD ?? ""}`).digest();
export const approvalToken = (jobId: string) => createHmac("sha256", key()).update(jobId).digest("base64url").slice(0, 32);
export function checkApprovalToken(jobId: string, token: string) {
  const want = Buffer.from(approvalToken(jobId));
  const got = Buffer.from(token ?? "");
  return want.length === got.length && timingSafeEqual(want, got);
}
export const approvalUrl = (jobId: string, slot?: number) => `${appUrl()}/print/${jobId}?t=${approvalToken(jobId)}${slot === undefined ? "" : `&slot=${slot}`}`;

// ── Making jobs ──────────────────────────────────────────────────────────

const fileKeyFor = (jobId: string) => `machine-jobs/${jobId}.gcode.3mf`;

/** Stores a sliced file on a job and reads its time and filaments. */
async function attachFile(jobId: string, bytes: Uint8Array, plate?: number) {
  const { plates } = readSliced(bytes);
  const p = plates.find((x) => x.index === plate) ?? plates[0];
  await getStorage().put(fileKeyFor(jobId), bytes);
  return { fileKey: fileKeyFor(jobId), plate: p.index, printSeconds: p.seconds || null, grams: p.grams || null, filaments: JSON.stringify(p.filaments) };
}

/** Your own sliced file, ready for Go. */
export async function createUploadJob(printerId: string, fileName: string, bytes: Uint8Array) {
  const title = fileName.replace(/\.gcode\.3mf$|\.3mf$/i, "").slice(0, 60) || "Print";
  readSliced(bytes); // throws a friendly error before anything is saved
  const job = await db.machineJob.create({ data: { printerId, title, source: "upload", status: "READY" } });
  return db.machineJob.update({ where: { id: job.id }, data: await attachFile(job.id, bytes) });
}

/** A sliced file for a job that couldn't be sliced here (or to replace the one it has). */
export async function replaceJobFile(jobId: string, bytes: Uint8Array) {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || !["NEEDS_FILE", "ASK", "READY"].includes(job.status)) throw new Error("That print can't take a new file now.");
  return db.machineJob.update({ where: { id: jobId }, data: { ...(await attachFile(jobId, bytes)), status: job.source === "upload" ? "READY" : "ASK", error: null } });
}

/** When on-demand began: older paid orders are never picked up by surprise. */
async function onDemandSince(): Promise<Date> {
  const row = await db.setting.findUnique({ where: { key: "on-demand-since" } });
  if (row) return new Date(JSON.parse(row.value) as string);
  const now = new Date();
  await db.setting.create({ data: { key: "on-demand-since", value: JSON.stringify(now.toISOString()) } }).catch(() => {});
  return now;
}

/** Paid orders on the on-demand printer that don't have a job yet: slice them and ask. */
export async function prepareOrderJobs(opts: { orderItemId?: string } = {}) {
  const printerId = onDemand.printerId;
  if (await isOutOfService(printerId)) return 0;
  const since = opts.orderItemId ? new Date(0) : await onDemandSince();
  const items = await db.orderItem.findMany({
    where: { ...(opts.orderItemId ? { id: opts.orderItemId } : {}), printerId, uploadId: { not: null }, order: { status: { in: ["PAID", "QUEUED"] }, archivedAt: null, createdAt: { gte: since } } },
    include: { order: { select: { id: true, orderNumber: true } }, upload: { select: { storageKey: true, fileDeletedAt: true } } },
    take: 10,
  });
  let made = 0;
  for (const item of items) {
    const exists = await db.machineJob.findFirst({ where: { orderItemId: item.id, status: { notIn: ["CANCELLED", "FAILED"] } } });
    if (exists) continue;
    const title = `${item.order.orderNumber} ${item.fileName}${item.quantity > 1 ? ` ×${item.quantity}` : ""}`.slice(0, 80);
    const job = await db.machineJob.create({ data: { printerId, title, source: "order", orderId: item.order.id, orderItemId: item.id, status: "PREPARING" } });
    made++;
    try {
      if (!item.upload || item.upload.fileDeletedAt) throw new SlicerNotSetUp("The customer's file is gone from storage.");
      const model = await getStorage().get(item.upload.storageKey);
      const sliced = await sliceItem(model, item);
      await db.machineJob.update({ where: { id: job.id }, data: { ...(await attachFile(job.id, sliced)), status: "ASK" } });
    } catch (err) {
      if (!(err instanceof SlicerNotSetUp)) logError("machine:slice", err);
      await db.machineJob.update({ where: { id: job.id }, data: { status: "NEEDS_FILE", error: err instanceof Error ? err.message : String(err) } });
    }
    await queueAsk(job.id);
  }
  return made;
}

/** Emails you "print this?" (through the outbox, so a mail hiccup retries). */
async function queueAsk(jobId: string) {
  await db.outboxJob.create({ data: { kind: "email", template: "print-approval", payload: JSON.stringify({ orderId: "", jobId }), dedupeKey: `print-approval:${jobId}` } }).catch(() => {});
  await db.machineJob.update({ where: { id: jobId }, data: { askedAt: new Date() } });
}

// ── Saying yes / no ──────────────────────────────────────────────────────

export type ApproveResult = { ok: true; message: string } | { ok: false; error: string };

/**
 * Yes, with these AMS slots (one per filament in the file). It starts now if
 * the printer is free and it can end by the cutoff; otherwise it waits.
 * `anyTime` (your own uploads only) skips the cutoff.
 */
export async function approveJob(jobId: string, amsMapping: number[], opts: StartOpts = {}): Promise<ApproveResult> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job) return { ok: false, error: "That print doesn't exist any more." };
  if (!["ASK", "READY"].includes(job.status)) return { ok: false, error: job.status === "NEEDS_FILE" ? "This one needs a sliced file first." : "This print was already answered." };
  if (await isOutOfService(job.printerId)) return { ok: false, error: `The ${printerName(job.printerId)} is out of service. Put it back in service first.` };
  const filaments = JSON.parse(job.filaments) as JobFilament[];
  const need = Math.max(1, filaments.length ? Math.max(...filaments.map((f) => f.id)) : 1);
  if (amsMapping.length < need || amsMapping.some((s) => !Number.isInteger(s) || s < 0)) return { ok: false, error: "Pick a filament for each colour." };

  const window = checkWindow(job.printSeconds ?? 0);
  if (!window.ok && window.reason === "too-long" && !opts.anyTime) {
    return { ok: false, error: `It's too long to finish in one day before ${onDemand.mustEndBy.replace(/^0/, "")}, so it can't run on its own. Start it from the printer if you want it anyway.` };
  }
  const startAfter = !opts.anyTime && !window.ok && window.reason !== "too-long" ? window.startAt : null;
  await db.machineJob.update({ where: { id: jobId }, data: { status: "WAITING", amsMapping: JSON.stringify(amsMapping.slice(0, need)), startAfter, approvedAt: new Date(), error: null } });
  const started = await tryStart(jobId, opts);
  if (started === "started") return { ok: true, message: `Started on the ${printerName(job.printerId)}.` };
  if (started === "plate") return { ok: true, message: "The camera thinks something is on the build plate, so it's waiting. Clear the plate and it starts by itself (or tick \"the plate is clear\" and press Go again)." };
  if (startAfter) return { ok: true, message: `It can't finish by ${onDemand.mustEndBy.replace(/^0/, "")} tonight, so it starts at ${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver", weekday: "short", hour: "numeric", minute: "2-digit" }).format(startAfter)}.` };
  return { ok: true, message: started === "busy" ? "The printer is busy. It starts as soon as it's free (if it can still end in time)." : `Saved. ${started}` };
}

export async function declineJob(jobId: string) {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || !["ASK", "READY", "NEEDS_FILE", "WAITING"].includes(job.status)) return false;
  await db.machineJob.update({ where: { id: jobId }, data: { status: "DECLINED" } });
  return true;
}

// ── Starting ─────────────────────────────────────────────────────────────

const starting = new Set<string>();

/**
 * anyTime: skip the cutoff (your own uploads). plateConfirmed: you looked and
 * said the plate is clear, so the camera check is skipped for this start only.
 */
type StartOpts = { anyTime?: boolean; plateConfirmed?: boolean };

/** Sends a WAITING job to the printer if it's free, the plate is clear and the window allows. */
async function tryStart(jobId: string, opts: StartOpts = {}): Promise<"started" | "busy" | "later" | "plate" | string> {
  if (starting.has(jobId)) return "busy";
  starting.add(jobId);
  try {
    const job = await db.machineJob.findUnique({ where: { id: jobId } });
    if (!job || job.status !== "WAITING" || !job.fileKey) return "later";
    if (job.startAfter && job.startAfter > new Date()) return "later";
    if (await isOutOfService(job.printerId)) return "later";
    if (!opts.anyTime && job.source === "order") {
      const w = checkWindow(job.printSeconds ?? 0);
      if (!w.ok) {
        // Missed tonight's window while waiting: try again tomorrow morning.
        if (w.reason !== "too-long") await db.machineJob.update({ where: { id: jobId }, data: { startAfter: w.startAt } });
        return "later";
      }
    }
    const live = await printerLive(job.printerId);
    if (!live.configured) return "The printer isn't connected to the site yet (see PRINTING.md).";
    if (!isIdle(live)) return "busy";
    // Only one job per printer at a time.
    const other = await db.machineJob.findFirst({ where: { printerId: job.printerId, status: { in: ["STARTING", "PRINTING"] } } });
    if (other) return "busy";

    // Never start on top of something: the camera must see an empty plate (or you said it's clear).
    if (!opts.plateConfirmed) {
      const plate = await checkPlate(job.printerId);
      if (!plate.clear) {
        await db.machineJob.update({ where: { id: jobId }, data: { error: `Waiting for a clear build plate. ${plate.reason}` } });
        await db.outboxJob.create({ data: { kind: "email", template: "plate-blocked", payload: JSON.stringify({ orderId: "", jobId }), dedupeKey: `plate-blocked:${jobId}` } }).catch(() => {});
        return "plate";
      }
    }

    await db.machineJob.update({ where: { id: jobId }, data: { status: "STARTING" } });
    try {
      const name = `cp-${job.id}.gcode.3mf`;
      await uploadToPrinter(job.printerId, name, await getStorage().get(job.fileKey));
      await startOnPrinter(job.printerId, { name, plate: job.plate, amsMapping: JSON.parse(job.amsMapping ?? "[0]") as number[], title: job.title });
      await db.machineJob.update({ where: { id: jobId }, data: { status: "PRINTING", startedAt: new Date(), error: null } });
      return "started";
    } catch (err) {
      logError("machine:start", err);
      await db.machineJob.update({ where: { id: jobId }, data: { status: "FAILED", error: err instanceof Error ? err.message : String(err) } });
      return `Couldn't start it: ${err instanceof Error ? err.message : err}`;
    }
  } finally {
    starting.delete(jobId);
  }
}

/** Go (the owner's own file): start now, or wait for the printer. */
export const goJob = (jobId: string, amsMapping: number[], opts: StartOpts) => approveJob(jobId, amsMapping, opts);

/** Start a waiting job now (after you cleared the plate, or to confirm it's clear). */
export async function startWaitingNow(jobId: string, opts: StartOpts): Promise<ApproveResult> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "WAITING") return { ok: false, error: "That print isn't waiting." };
  if (job.startAfter && job.startAfter > new Date() && !opts.anyTime) return { ok: false, error: "It's waiting for the morning so it can end before the cutoff." };
  await db.machineJob.update({ where: { id: jobId }, data: { startAfter: null } });
  const r = await tryStart(jobId, { ...opts, anyTime: opts.anyTime || job.source === "upload" });
  if (r === "started") return { ok: true, message: "Started." };
  if (r === "plate") return { ok: false, error: "The camera still sees something on the plate." };
  if (r === "busy") return { ok: false, error: "The printer is busy." };
  if (r === "later") return { ok: false, error: "It can't end before the cutoff now, so it'll start in the morning." };
  return { ok: false, error: r };
}

/** Every minute: prepare new orders, start waiting jobs, notice finished ones. */
export async function machineTick() {
  if (onDemand.autoPrepare) await prepareOrderJobs().catch((err) => logError("machine:prepare", err));
  const waiting = await db.machineJob.findMany({ where: { status: "WAITING" }, orderBy: { approvedAt: "asc" } });
  for (const j of waiting) {
    const r = await tryStart(j.id, { anyTime: j.source === "upload" });
    if (r === "started") break;
  }
  const printing = await db.machineJob.findMany({ where: { status: "PRINTING" } });
  for (const j of printing) {
    const live = await printerLive(j.printerId, 0);
    if (!live.online || !j.startedAt || Date.now() - j.startedAt.getTime() < 3 * 60_000) continue;
    if (live.state === "FINISH" || live.state === "IDLE") await db.machineJob.update({ where: { id: j.id }, data: { status: "DONE", finishedAt: new Date() } });
    else if (live.state === "FAILED") await db.machineJob.update({ where: { id: j.id }, data: { status: "FAILED", finishedAt: new Date(), error: "The printer stopped the print." } });
  }
}

/** Matches an order's colour to a loaded AMS slot (same type first, then nearest colour). */
export function suggestSlot(want: { type: string; color: string }, slots: { index: number; type: string; color: string | null; empty: boolean }[]) {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  const a = rgb(want.color);
  const usable = slots.filter((s) => !s.empty && s.color);
  const score = (s: (typeof usable)[number]) => (s.type.toUpperCase().startsWith(want.type.toUpperCase().slice(0, 3)) ? 0 : 1e6) + rgb(s.color!).reduce((d, v, i) => d + (v - a[i]) ** 2, 0);
  return usable.sort((x, y) => score(x) - score(y))[0]?.index ?? null;
}
