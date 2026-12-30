import "server-only";
import { pickup } from "@config/pickup";
import { db } from "@/lib/db";

/*
 * Tells customers their order is printing, without flooding them:
 *  - at most one "on the print bed" and one "printed" email per order, however many plates or copies it has;
 *  - "on the print bed" goes out when the first plate starts, and is skipped when the whole order prints in
 *    under 45 minutes (the "printed" email follows so soon that one email is plenty), unless it waited in the queue;
 *  - "printed" goes out only when every custom print in the order has finished on a connected printer;
 *    a part you print some other way means you'll send the next email yourself (Ready);
 *  - nothing goes out if you already moved the order past that step, and "printed" waits for 8 am
 *    when a print ends overnight.
 * Each also moves the order along (Printing, then Post-processing) so the status page matches.
 */

const SHORT_SECONDS = 45 * 60;
const QUIET_FROM = 21; // 9 pm
const QUIET_UNTIL = 8; // 8 am

const NOT_STARTED = ["PREPARING", "ASK", "READY", "NEEDS_FILE", "WAITING", "STARTING", "PRINTING"];

/** 323 min → "about 5 h 23 min". */
export function aboutTime(seconds: number) {
  const m = Math.max(1, Math.round(seconds / 60));
  const h = Math.floor(m / 60);
  return `about ${h ? `${h} h ${m % 60} min` : `${m} min`}`;
}

/** The next 8 am (shop time) when it's quiet hours now; otherwise now. */
export function afterQuietHours(now = new Date()): Date {
  const hour = Number(new Intl.DateTimeFormat("en-CA", { hour: "numeric", hourCycle: "h23", timeZone: pickup.timeZone }).format(now));
  if (hour >= QUIET_UNTIL && hour < QUIET_FROM) return now;
  const hoursToGo = (QUIET_UNTIL - hour + 24) % 24 || 24;
  const minutes = Number(new Intl.DateTimeFormat("en-CA", { minute: "numeric", timeZone: pickup.timeZone }).format(now));
  return new Date(now.getTime() + (hoursToGo * 60 - minutes) * 60_000);
}

/** A plate for this order just started printing. `waited`: it was in the queue first. */
export async function notifyPrintStarted(orderId: string, waited = false) {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { status: true, customerEmail: true } });
  // Already Printing or further along: they've heard (or you're handling it).
  if (!order || !["PAID", "QUEUED"].includes(order.status)) return;
  const jobs = await db.machineJob.findMany({ where: { orderId, status: { in: NOT_STARTED } }, select: { printSeconds: true } });
  const seconds = jobs.reduce((n, j) => n + (j.printSeconds ?? 0), 0);
  const email = !!order.customerEmail && (waited || seconds >= SHORT_SECONDS);

  await db.$transaction(async (tx) => {
    const moved = await tx.order.updateMany({ where: { id: orderId, status: order.status }, data: { status: "PRINTING" } });
    if (!moved.count) return;
    await tx.orderStatusEvent.create({ data: { orderId, fromStatus: order.status, toStatus: "PRINTING", note: "Started on the printer.", customerNotified: email } });
    if (email) {
      await tx.outboxJob.create({
        data: { kind: "email", template: "on-print-bed", payload: JSON.stringify({ orderId, hours: aboutTime(seconds) }), dedupeKey: `${orderId}:on-print-bed` },
      });
    }
  });
}

/** A plate for this order finished. Emails once every custom print in it is done. */
export async function notifyPrintFinished(orderId: string) {
  const order = await db.order.findUnique({ where: { id: orderId }, select: { status: true, customerEmail: true, items: { where: { uploadId: { not: null } }, select: { id: true } } } });
  if (!order || !["PAID", "QUEUED", "PRINTING"].includes(order.status) || !order.items.length) return;
  const jobs = await db.machineJob.findMany({ where: { orderId }, select: { orderItemId: true, status: true } });
  if (jobs.some((j) => NOT_STARTED.includes(j.status))) return; // more plates to go
  const done = new Set(jobs.filter((j) => j.status === "DONE").map((j) => j.orderItemId));
  if (!order.items.every((i) => done.has(i.id))) return; // something failed or prints elsewhere: you'll take it from here
  const email = !!order.customerEmail;

  await db.$transaction(async (tx) => {
    const moved = await tx.order.updateMany({ where: { id: orderId, status: order.status }, data: { status: "POST_PROCESSING" } });
    if (!moved.count) return;
    await tx.orderStatusEvent.create({ data: { orderId, fromStatus: order.status, toStatus: "POST_PROCESSING", note: "Finished on the printer.", customerNotified: email } });
    if (email) {
      await tx.outboxJob.create({
        data: { kind: "email", template: "printed", payload: JSON.stringify({ orderId }), dedupeKey: `${orderId}:printed`, nextAttemptAt: afterQuietHours() },
      });
    }
  });
}
