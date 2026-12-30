import "server-only";
import { closeLoadedColours } from "@/lib/pages/colours";
import { waitingInLine } from "./queue";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { onDemand, printers } from "@config/printers";
import { logError } from "@/lib/api";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/email/data";
import { isOutOfService } from "@/lib/printers/service";
import { getStorage } from "@/lib/storage";
import { checkPlate, snapshot } from "./camera";
import { notifyPrintFinished, notifyPrintStarted } from "./notify";
import { brandPrintFile, screenTitle, screenName } from "./screen";
import { isLightLabOrder } from "@/lib/shop/brand";
import { madeToOrder, matchSpools, pickPrintFile, SHOP_PRINTER_ID } from "./shop-print";
import { isIdle, printerLive, removeFromPrinter, startOnPrinter, uploadToPrinter } from "./printer";
import { readSliced, type SlicedPlate } from "./sliced";
import { sliceItem, SlicerNotSetUp } from "./slice";
import { forgetPlateOk, plateOk, savePlateOk } from "./plate-ok";
import { getEffectiveConfig } from "@/lib/config/effective";
import { parseModel } from "@/lib/model/parse";
import { pictureIn, saveJobPhoto } from "./job-photo";
import { livePercent } from "./filament-log";
import { checkWindow, clockLabel, whenLabel } from "./window";
import { pushOwner } from "@/lib/notify/push";

/*
 * Prints sent to a networked printer. Each one is a MachineJob:
 *   order paid → PREPARING (slicing) → ASK (emailed you) → you pick filament and say yes
 *   → WAITING (until the printer is free and it can end by the cutoff) → STARTING → PRINTING → DONE
 * Your own uploads skip the email: READY → Go. Ones from a print page (/for/<name>, src/lib/pages) do too,
 * but they always keep to the cutoff and the clear-plate check.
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
export async function attachFile(jobId: string, bytes: Uint8Array, plate?: number) {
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
  const saved = await db.machineJob.update({ where: { id: job.id }, data: await attachFile(job.id, bytes) });
  await saveJobPhoto(job.id, { pictures: [pictureIn(bytes, saved.plate)] });
  return saved;
}

/** A sliced file for a job that couldn't be sliced here (or to replace the one it has). */
export async function replaceJobFile(jobId: string, bytes: Uint8Array) {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || !["NEEDS_FILE", "ASK", "READY"].includes(job.status)) throw new Error("That print can't take a new file now.");
  return db.machineJob.update({ where: { id: jobId }, data: { ...(await attachFile(jobId, bytes)), status: job.source === "order" ? "ASK" : "READY", error: null } });
}

/** Orders "Start 3D print" works on: anything not finished yet. */
const ACTIVE_ORDER = ["PAID", "QUEUED", "PRINTING", "POST_PROCESSING"];

/**
 * "Start 3D print" on an order's page: its prints go through exactly what a new
 * order does (slice and ask you, or start by itself for LightLab), even for
 * older orders. Prints it already has are left alone.
 */
export async function startOrderPrint(orderId: string): Promise<ApproveResult> {
  if (await isOutOfService(onDemand.printerId)) return { ok: false, error: `The ${printerName(onDemand.printerId)} is out of service.` };
  const made = (await prepareOrderJobs({ orderId })) + (await prepareShopJobs({ orderId }));
  const jobs = await db.machineJob.findMany({ where: { orderId, status: { in: ACTIVE } }, select: { status: true } });
  if (!made) {
    if (jobs.length) return { ok: false, error: "This order is already with the printer. See Print now." };
    return { ok: false, error: `Nothing in this order can go to the ${printerName(onDemand.printerId)}: no custom prints on it, and no made-to-order products with a .gcode.3mf.` };
  }
  const n = (st: string) => jobs.filter((j) => j.status === st).length;
  const parts = [n("PRINTING") && `${n("PRINTING")} printing`, n("WAITING") && `${n("WAITING")} waiting for the printer`, n("ASK") && `${n("ASK")} waiting for your yes (check your email)`, n("NEEDS_FILE") && `${n("NEEDS_FILE")} needing a sliced file`].filter(Boolean);
  return { ok: true, message: `Sent to the ${printerName(onDemand.printerId)}: ${parts.join(", ") || "getting ready"}.` };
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
export async function prepareOrderJobs(opts: { orderItemId?: string; orderId?: string } = {}) {
  const printerId = onDemand.printerId;
  if (await isOutOfService(printerId)) return 0;
  const picked = !!(opts.orderItemId || opts.orderId);
  const since = picked ? new Date(0) : await onDemandSince();
  const items = await db.orderItem.findMany({
    where: { ...(opts.orderItemId ? { id: opts.orderItemId } : {}), ...(opts.orderId ? { orderId: opts.orderId } : {}), printerId, uploadId: { not: null }, order: { status: { in: picked ? ACTIVE_ORDER : ["PAID", "QUEUED"] }, archivedAt: picked ? undefined : null, createdAt: { gte: since } } },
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
      const color = (await getEffectiveConfig()).materials.find((m) => m.id === item.material)?.colors.find((c) => c.id === item.colorId)?.hex ?? null;
      const picture = pictureIn(model);
      await saveJobPhoto(job.id, { pictures: [picture], model: picture ? undefined : { positions: parseModel(model).positions, color } });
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

/**
 * Paid LightLab orders for made-to-order products that have a print file: one
 * job per lamp. Each starts by itself when its colour is loaded (then waits for
 * a clear plate and the time window as usual); otherwise you get the email.
 * See shop-print.ts.
 */
export async function prepareShopJobs(opts: { orderId?: string } = {}) {
  const printerId = onDemand.printerId;
  if (await isOutOfService(printerId)) return 0;
  const since = opts.orderId ? new Date(0) : await onDemandSince();
  const items = await db.orderItem.findMany({
    where: { ...(opts.orderId ? { orderId: opts.orderId } : {}), printerId: SHOP_PRINTER_ID, productId: { not: null }, order: { status: { in: opts.orderId ? ACTIVE_ORDER : ["PAID", "QUEUED"] }, archivedAt: opts.orderId ? undefined : null, createdAt: { gte: since } } },
    include: { order: { select: { id: true, orderNumber: true } }, product: { include: { files: true } } },
    take: 10,
  });
  let made = 0;
  let live: Awaited<ReturnType<typeof printerLive>> | null = null;
  for (const item of items) {
    if (!item.product || !madeToOrder(item.product, item.variantId)) continue;
    const file = pickPrintFile(item.product.files, item.colorName || null);
    if (!file) continue; // nothing to print from: you make it the usual way
    const have = await db.machineJob.count({ where: { orderItemId: item.id, status: { notIn: ["CANCELLED", "FAILED"] } } });
    const hex = item.variantId ? ((JSON.parse(item.product.variants) as { id: string; hex: string | null }[]).find((v) => v.id === item.variantId)?.hex ?? null) : null;
    for (let n = have; n < item.quantity; n++) {
      const title = `${item.order.orderNumber} ${item.product.name}${item.colorName ? ` (${item.colorName})` : ""}${item.quantity > 1 ? ` ${n + 1} of ${item.quantity}` : ""}`.slice(0, 80);
      const job = await db.machineJob.create({ data: { printerId, title, source: "order", orderId: item.order.id, orderItemId: item.id, status: "PREPARING" } });
      made++;
      try {
        const bytes = await getStorage().get(file.storageKey);
        await db.machineJob.update({ where: { id: job.id }, data: { ...(await attachFile(job.id, bytes)), status: "ASK" } });
      } catch (err) {
        logError("machine:shop-file", err);
        await db.machineJob.update({ where: { id: job.id }, data: { status: "NEEDS_FILE", error: `Couldn't read ${file.fileName}: ${err instanceof Error ? err.message : err}` } });
        await queueAsk(job.id);
        continue;
      }
      live ??= await printerLive(printerId);
      const filaments = JSON.parse((await db.machineJob.findUnique({ where: { id: job.id } }))!.filaments) as JobFilament[];
      const spools = matchSpools(filaments, live.slots, hex);
      const r = "mapping" in spools ? await approveJob(job.id, spools.mapping) : null;
      if (!r?.ok) {
        // Colour not loaded, or too long for one day: ask you instead.
        const why = "missing" in spools ? spools.missing : r && !r.ok ? r.error : "";
        await db.machineJob.update({ where: { id: job.id }, data: { status: "ASK", error: why ? `Didn't start by itself: ${why}` : null } });
        await queueAsk(job.id);
      }
    }
  }
  return made;
}

const PRINT_NOW = "/admin/print-now";

/** Emails you "print this?" (through the outbox, so a mail hiccup retries). */
async function queueAsk(jobId: string) {
  await db.outboxJob.create({ data: { kind: "email", template: "print-approval", payload: JSON.stringify({ orderId: "", jobId }), dedupeKey: `print-approval:${jobId}` } }).catch(() => {});
  const job = await db.machineJob.update({ where: { id: jobId }, data: { askedAt: new Date() } });
  await pushOwner({ title: job.status === "NEEDS_FILE" ? "An order needs a sliced file" : "Print this?", body: job.title, url: PRINT_NOW, tag: `print-${jobId}` }, `push:ask:${jobId}`);
}

// ── Saying yes / no ──────────────────────────────────────────────────────

export type ApproveResult = { ok: true; message: string } | { ok: false; error: string };

/**
 * Yes, with these AMS slots (one per filament in the file). It starts now if
 * the printer is free and it can end by the cutoff; otherwise it waits.
 * `anyTime` (Admin > Print now only) skips the time rules, and is remembered while it waits.
 */
export async function approveJob(jobId: string, amsMapping: number[], opts: StartOpts = {}): Promise<ApproveResult> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job) return { ok: false, error: "That print doesn't exist any more." };
  if (!["ASK", "READY"].includes(job.status)) return { ok: false, error: job.status === "NEEDS_FILE" ? "This one needs a sliced file first." : "This print was already answered." };
  if (await isOutOfService(job.printerId)) return { ok: false, error: `The ${printerName(job.printerId)} is out of service. Put it back in service first.` };
  const filaments = JSON.parse(job.filaments) as JobFilament[];
  const need = Math.max(1, filaments.length ? Math.max(...filaments.map((f) => f.id)) : 1);
  if (amsMapping.length < need || amsMapping.some((s) => !Number.isInteger(s) || s < 0)) return { ok: false, error: "Pick a filament for each colour." };

  if (opts.startAt) {
    const bad = await scheduleProblem(job, opts.startAt, opts.anyTime);
    if (bad) return { ok: false, error: bad };
    await db.machineJob.update({ where: { id: jobId }, data: { status: "WAITING", amsMapping: JSON.stringify(amsMapping.slice(0, need)), startAfter: opts.startAt, anyTime: !!opts.anyTime, approvedAt: new Date(), error: null } });
    return { ok: true, message: `Scheduled. It starts by itself ${whenLabel(opts.startAt)}.` };
  }

  const window = checkWindow(job.printSeconds ?? 0);
  if (!window.ok && window.reason === "too-long" && !opts.anyTime) {
    return { ok: false, error: `It's too long to finish in one day before ${onDemand.mustEndBy.replace(/^0/, "")}, so it can't run on its own.${job.source === "page" ? "" : " Tick \"Print it anyway\" in Print now to run it."}` };
  }
  const startAfter = !opts.anyTime && !window.ok && window.reason !== "too-long" ? window.startAt : null;
  await db.machineJob.update({ where: { id: jobId }, data: { status: "WAITING", amsMapping: JSON.stringify(amsMapping.slice(0, need)), startAfter, anyTime: !!opts.anyTime, approvedAt: new Date(), error: null } });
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
 * anyTime: skip the time rules (you said so in Print now). plateConfirmed: you looked and
 * said the plate is clear, so the camera check is skipped for this start only.
 */
type StartOpts = { anyTime?: boolean; plateConfirmed?: boolean; startAt?: Date };

/** Why a print can't be scheduled for `at`, or null if it can. It must fit the day's window, unless you say it can run any time. */
async function scheduleProblem(job: { printSeconds: number | null }, at: Date, anyTime?: boolean) {
  if (Number.isNaN(at.getTime())) return "Pick a date and time.";
  if (at.getTime() < Date.now() - 60_000) return "That time has already gone.";
  if (at.getTime() > Date.now() + 60 * 86400_000) return "Pick a time in the next two months.";
  if (anyTime) return null;
  const w = checkWindow(job.printSeconds ?? 0, at);
  if (w.ok) return null;
  const t = (hhmm: string) => hhmm.replace(/^0/, "");
  const to = t(onDemand.mustEndBy);
  if (w.reason === "too-long") return `It's too long to fit between ${t(onDemand.earliestStart)} and ${to}.`;
  return w.reason === "too-early"
    ? `Nothing starts before ${t(onDemand.earliestStart)} on weekdays or ${t(onDemand.weekendStart)} on weekends.`
    : `Starting then, it wouldn't finish by ${to}. The soonest it fits is ${whenLabel(w.startAt)}.`;
}

/** Move a waiting print to a set time, or null for "as soon as it can". */
export async function scheduleWaiting(jobId: string, at: Date | null, anyTime?: boolean): Promise<ApproveResult> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "WAITING") return { ok: false, error: "That print isn't waiting any more." };
  if (at) {
    const bad = await scheduleProblem(job, at, anyTime);
    if (bad) return { ok: false, error: bad };
  }
  await db.machineJob.update({ where: { id: jobId }, data: { startAfter: at, anyTime: !!anyTime, error: null } });
  return { ok: true, message: at ? `It starts by itself ${whenLabel(at)}.` : anyTime ? "It starts as soon as the printer is free." : "It starts as soon as the printer and the time window allow." };
}

/** Sends a WAITING job to the printer if it's free, the plate is clear and the window allows. */
async function tryStart(jobId: string, opts: StartOpts = {}): Promise<"started" | "busy" | "later" | "plate" | string> {
  if (starting.has(jobId)) return "busy";
  starting.add(jobId);
  try {
    const job = await db.machineJob.findUnique({ where: { id: jobId } });
    if (!job || job.status !== "WAITING" || !job.fileKey) return "later";
    if (job.startAfter && job.startAfter > new Date()) return "later";
    // It sat in the queue (for the morning, the printer or the plate), so they aren't watching for it any more.
    const waited = !!job.startAfter || !!job.error || (!!job.approvedAt && Date.now() - job.approvedAt.getTime() > 60_000);
    if (await isOutOfService(job.printerId)) return "later";
    if (!opts.anyTime && !job.anyTime && job.source !== "upload") {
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
    if (!opts.plateConfirmed && !(await plateOk(job.printerId, live.job))) {
      const plate = await checkPlate(job.printerId);
      if (!plate.clear) {
        await db.machineJob.update({ where: { id: jobId }, data: { error: `Waiting for a clear build plate. ${plate.reason}` } });
        await db.outboxJob.create({ data: { kind: "email", template: "plate-blocked", payload: JSON.stringify({ orderId: "", jobId }), dedupeKey: `plate-blocked:${jobId}` } }).catch(() => {});
        await pushOwner({ title: "Clear the plate", body: `${job.title} is waiting. Press "The plate is clear" when it is.`, url: PRINT_NOW, tag: `print-${jobId}` }, `push:plate:${jobId}`);
        return "plate";
      }
    }

    // What's in the chosen slots right now, for the filament-used log.
    const mapping = JSON.parse(job.amsMapping ?? "[0]") as number[];
    const spools = mapping.map((i) => live.slots.find((sl) => sl.index === i)).map((sl) => (sl ? { type: sl.type, color: sl.color, name: sl.name } : null));
    await db.machineJob.update({ where: { id: jobId }, data: { status: "STARTING", spools: JSON.stringify(spools) } });
    try {
      const name = printerFileName(job.id);
      const { bytes, title } = await forTheScreen(job, await getStorage().get(job.fileKey));
      await uploadToPrinter(job.printerId, name, bytes);
      await startOnPrinter(job.printerId, { name, plate: job.plate, amsMapping: JSON.parse(job.amsMapping ?? "[0]") as number[], title });
      await db.machineJob.update({ where: { id: jobId }, data: { status: "PRINTING", startedAt: new Date(), error: null } });
      await forgetPlateOk(job.printerId); // it isn't clear now
      const who = await pageWho(job);
      if (who || waited) await pushOwner({ title: who ? `${who.name} is printing` : "A queued print started", body: `${who?.what ?? job.title}${job.printSeconds ? `. Done around ${clockLabel(new Date(Date.now() + job.printSeconds * 1000))}` : ""}`, url: PRINT_NOW, tag: `print-${jobId}` }, `push:started:${jobId}`);
      if (who && waited) await db.outboxJob.create({ data: { kind: "email", template: "print-started", payload: JSON.stringify({ orderId: "", jobId }), dedupeKey: `print-started:${jobId}` } }).catch((err) => logError("machine:email-start", err));
      if (job.orderId) await notifyPrintStarted(job.orderId, waited).catch((err) => logError("machine:notify-start", err));
      return "started";
    } catch (err) {
      logError("machine:start", err);
      await removeFromPrinter(job.printerId, { names: [printerFileName(job.id)] }).catch(() => {});
      await db.machineJob.update({ where: { id: jobId }, data: { status: "FAILED", error: err instanceof Error ? err.message : String(err) } });
      await printProblem(jobId, "failed", `It couldn't start: ${err instanceof Error ? err.message : err}`, 0);
      return `Couldn't start it: ${err instanceof Error ? err.message : err}`;
    }
  } finally {
    starting.delete(jobId);
  }
}

/** Prints from a print page: whose it is and what it is ("Luca Arduini", "Sealed Envelope"). */
export async function pageWho(job: { pageId: string | null; title: string }) {
  const page = job.pageId ? await db.printPage.findUnique({ where: { id: job.pageId }, select: { name: true } }) : null;
  return page ? { name: page.name, what: job.title.startsWith(`${page.name}: `) ? job.title.slice(page.name.length + 2) : job.title } : null;
}

/**
 * The badge as the plate picture and the person in the print's name: "CP-1234 · Sam R." with the
 * Coastline (or LightLab) badge for orders, "Luca A. · Sealed Envelope" for print pages. Never blocks a print.
 */
async function forTheScreen(job: { orderId: string | null; pageId: string | null; plate: number; title: string }, bytes: Uint8Array) {
  try {
    const page = await pageWho(job);
    if (page) return { bytes: await brandPrintFile(bytes, job.plate, { orderNumber: page.what, name: page.name }), title: [screenName(page.name), page.what].filter(Boolean).join(" · ").slice(0, 60) };
    if (!job.orderId) return { bytes, title: job.title };
    const order = await db.order.findUnique({ where: { id: job.orderId }, select: { orderNumber: true, customerName: true, items: { select: { productId: true, printerId: true } } } });
    if (!order) return { bytes, title: job.title };
    const who = { orderNumber: order.orderNumber, name: order.customerName, brand: isLightLabOrder(order.items) ? ("lightlab" as const) : ("coastline" as const) };
    return { bytes: await brandPrintFile(bytes, job.plate, who), title: screenTitle(order.orderNumber, order.customerName) };
  } catch (err) {
    logError("machine:screen", err);
    return { bytes, title: job.title };
  }
}

/** Go (the owner's own file): start now, or wait for the printer. */
export const goJob = (jobId: string, amsMapping: number[], opts: StartOpts) => approveJob(jobId, amsMapping, opts);

/** Change which AMS slot(s) a waiting job uses; it starts with these when its time comes. */
export async function setWaitingSlots(jobId: string, amsMapping: number[]): Promise<ApproveResult> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "WAITING") return { ok: false, error: "That print isn't waiting any more." };
  const filaments = JSON.parse(job.filaments) as JobFilament[];
  const need = Math.max(1, filaments.length ? Math.max(...filaments.map((f) => f.id)) : 1);
  if (amsMapping.length < need || amsMapping.some((s) => !Number.isInteger(s) || s < 0)) return { ok: false, error: "Pick a filament for each colour." };
  await db.machineJob.update({ where: { id: jobId }, data: { amsMapping: JSON.stringify(amsMapping.slice(0, need)) } });
  return { ok: true, message: "Saved." };
}

/** Start a waiting job now (after you cleared the plate, or to confirm it's clear). Saves `amsMapping` first if given. */
export async function startWaitingNow(jobId: string, opts: StartOpts, amsMapping?: number[]): Promise<ApproveResult> {
  if (amsMapping) {
    const saved = await setWaitingSlots(jobId, amsMapping);
    if (!saved.ok) return saved;
  }
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "WAITING") return { ok: false, error: "That print isn't waiting." };
  if (job.startAfter && job.startAfter > new Date() && !opts.anyTime) return { ok: false, error: "It's waiting for its time so it can end before the cutoff. Tick \"Print it anyway\" in Print now to start it." };
  await db.machineJob.update({ where: { id: jobId }, data: { startAfter: null, ...(opts.anyTime ? { anyTime: true } : {}) } });
  const r = await tryStart(jobId, { ...opts, anyTime: opts.anyTime || job.source === "upload" });
  if (r === "started") return { ok: true, message: "Started." };
  if (r === "plate") return { ok: false, error: "The camera still sees something on the plate." };
  if (r === "busy") return opts.anyTime ? { ok: true, message: "The printer is busy. It starts as soon as it's free, whatever the time." } : { ok: false, error: "The printer is busy." };
  if (r === "later") return { ok: false, error: "It can't end before the cutoff now, so it'll start in the morning." };
  return { ok: false, error: r };
}

export const printerFileName = (jobId: string) => `cp-${jobId}.gcode.3mf`;

/** Once an hour, while nothing's printing: clear any of the site's old files a missed cleanup left behind. */
let lastSweep = 0;
async function sweepPrinterFiles() {
  if (Date.now() - lastSweep < 60 * 60_000) return;
  lastSweep = Date.now();
  const busy = await db.machineJob.findMany({ where: { status: { in: ["STARTING", "PRINTING"] } }, select: { id: true, printerId: true } });
  const printerIds = [...new Set((await db.machineJob.findMany({ where: { fileKey: { not: null } }, select: { printerId: true }, distinct: ["printerId"] })).map((j) => j.printerId))];
  for (const printerId of printerIds) {
    if (busy.some((b) => b.printerId === printerId)) continue;
    await removeFromPrinter(printerId, { sweep: true }).catch((err) => logError("machine:sweep", err));
  }
}

/** Progress seen per printing job (in memory: a restart just starts watching again). */
const watching: Record<string, { percent: number; since: number; seen: number }> = {};

/** Emails the "print problem" alert, once per job for each kind of problem. */
async function printProblem(jobId: string, kind: "failed" | "error" | "stuck" | "offline", detail: string, percent: number) {
  await db.outboxJob.create({ data: { kind: "email", template: "print-problem", payload: JSON.stringify({ orderId: "", jobId, kind, detail, percent }), dedupeKey: `print-problem:${kind}:${jobId}` } }).catch(() => {});
  const job = await db.machineJob.findUnique({ where: { id: jobId }, select: { title: true } });
  const title = { failed: "A print failed", error: "The printer has a problem", stuck: "A print looks stuck", offline: "The printer went quiet" }[kind];
  await pushOwner({ title, body: `${job?.title ?? "A print"}${percent ? ` (${percent}%)` : ""}`, url: PRINT_NOW, tag: `print-${jobId}` }, `push:problem:${kind}:${jobId}`);
}

/** Starts the first waiting print that can go now, and says which. */
async function startNext() {
  for (const j of await waitingInLine()) if ((await tryStart(j.id, { anyTime: j.source === "upload" })) === "started") return j.title;
  return null;
}

/** "The plate is clear": saved for the next print, which starts straight away if one's waiting and it's allowed to. */
export async function sayPlateClear(printerId: string): Promise<{ ok: true; message: string; saved: boolean } | { ok: false; error: string }> {
  const live = await printerLive(printerId);
  if (!live.online) return { ok: false, error: "The printer is off or offline right now." };
  if (!isIdle(live)) return { ok: false, error: "It's printing right now. Press this once that print is off the plate." };
  await savePlateOk(printerId, live.job);
  await db.machineJob.updateMany({ where: { printerId, status: "WAITING", error: { startsWith: "Waiting for a clear build plate" } }, data: { error: null } });
  const started = await startNext();
  return started ? { ok: true, message: `Started ${started}.`, saved: false } : { ok: true, message: "Saved. The next print goes by itself.", saved: true };
}

export const finishedPhotoKey = (jobId: string) => `finished-photos/${jobId}.jpg`;

/** Tells whoever sent it from their print page that it's done, with a photo while it's still on the plate. */
async function finishedEmail(job: { id: string; printerId: string }, onPlate: boolean) {
  const photo = onPlate ? await Promise.resolve().then(() => snapshot(job.printerId)).catch(() => null) : null;
  if (photo) await getStorage().put(finishedPhotoKey(job.id), new Uint8Array(photo));
  await db.outboxJob.create({ data: { kind: "email", template: "print-finished", payload: JSON.stringify({ orderId: "", jobId: job.id }), dedupeKey: `print-finished:${job.id}` } });
}

/** Every minute: prepare new orders, start waiting jobs, notice finished ones. */
export async function machineTick() {
  if (onDemand.autoPrepare) await prepareOrderJobs().catch((err) => logError("machine:prepare", err));
  if (onDemand.autoPrepare) await prepareShopJobs().catch((err) => logError("machine:prepare-shop", err));
  // Something started on the printer itself: whatever you said about the plate is out of date.
  if (await plateOk(onDemand.printerId)) {
    const live = await printerLive(onDemand.printerId, 0);
    if (live.online && !isIdle(live)) await forgetPlateOk(onDemand.printerId);
  }
  await closeLoadedColours(onDemand.printerId).catch((err) => logError("machine:colours", err));
  await startNext();
  const printing = await db.machineJob.findMany({ where: { status: "PRINTING" } });
  for (const j of printing) {
    const live = await printerLive(j.printerId, 0);
    const watch = (watching[j.id] ??= { percent: -1, since: Date.now(), seen: Date.now() });
    if (!live.online) {
      // Quiet for 15 minutes mid-print: worth a look.
      if (Date.now() - watch.seen > 15 * 60_000) await printProblem(j.id, "offline", `${Math.round((Date.now() - watch.seen) / 60_000)} minutes`, Math.max(0, watch.percent));
      continue;
    }
    watch.seen = Date.now();
    if (!j.startedAt || Date.now() - j.startedAt.getTime() < 3 * 60_000) continue;
    if (live.state === "FINISH" || live.state === "IDLE") {
      await db.machineJob.update({ where: { id: j.id }, data: { status: "DONE", finishedAt: new Date() } });
      await pushOwner({ title: "Print finished", body: `${j.title}. Take it off, then press "The plate is clear".`, url: PRINT_NOW, tag: `print-${j.id}` }, `push:done:${j.id}`);
      if (j.pageId) await finishedEmail(j, live.state === "FINISH").catch((err) => logError("machine:email-done", err));
      if (j.orderId) await notifyPrintFinished(j.orderId).catch((err) => logError("machine:notify-done", err));
    } else if (live.state === "FAILED") {
      const why = live.printError ? `The printer stopped it (error ${live.printError}).` : "The printer stopped the print.";
      await db.machineJob.update({ where: { id: j.id }, data: { status: "FAILED", finishedAt: new Date(), error: why } });
      await printProblem(j.id, "failed", why, live.percent);
    } else {
      const at = livePercent(live);
      if (at !== null && at > (j.printedPercent ?? 0)) await db.machineJob.update({ where: { id: j.id }, data: { printedPercent: at } });
      if (live.printError) await printProblem(j.id, "error", `error ${live.printError}${live.state === "PAUSE" ? " (it's paused)" : ""}.`, live.percent);
      // Same percent for 30 minutes while it says it's running: stuck. (Pauses don't count.)
      if (live.percent !== watch.percent || live.state !== "RUNNING") Object.assign(watch, { percent: live.percent, since: Date.now() });
      else if (Date.now() - watch.since > 30 * 60_000) await printProblem(j.id, "stuck", `${Math.round((Date.now() - watch.since) / 60_000)} minutes`, live.percent);
      continue;
    }
    delete watching[j.id];
    // Done with the file: take it off the printer so it doesn't fill up.
    await removeFromPrinter(j.printerId, { names: [printerFileName(j.id)] }).catch((err) => logError("machine:cleanup", err));
  }
  await sweepPrinterFiles();
}

/** Matches an order's colour to a loaded AMS slot (same type first, then nearest colour). */
export function suggestSlot(want: { type: string; color: string }, slots: { index: number; type: string; color: string | null; empty: boolean }[]) {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  const a = rgb(want.color);
  const usable = slots.filter((s) => !s.empty && s.color);
  const score = (s: (typeof usable)[number]) => (s.type.toUpperCase().startsWith(want.type.toUpperCase().slice(0, 3)) ? 0 : 1e6) + rgb(s.color!).reduce((d, v, i) => d + (v - a[i]) ** 2, 0);
  return usable.sort((x, y) => score(x) - score(y))[0]?.index ?? null;
}
