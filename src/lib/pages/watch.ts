import "server-only";
import type { MachineJob, PrintPage } from "@/generated/prisma/client";
import { livePhoto, type Photo } from "@/lib/bambu/live-camera";
import { whenLabel } from "@/lib/bambu/window";
import { db } from "@/lib/db";
import { watchedJobId, watchToken } from "./auth";
import { PageError, pageStatus } from "./prints";

/*
 * A print's status page (/watch/<token>): the camera, how far it is and when
 * it's done. The link is the key, so it works from an email without logging
 * in, for that one print only. The camera shows only while that print is
 * printing: before and after, what's on the plate could be a customer's.
 */

const KEEP_MS = 3 * 86_400_000;

async function watched(token: string): Promise<{ job: MachineJob; page: PrintPage } | null> {
  const id = watchedJobId(token);
  const job = id ? await db.machineJob.findUnique({ where: { id } }) : null;
  if (!job?.pageId || (job.finishedAt && Date.now() - job.finishedAt.getTime() > KEEP_MS)) return null;
  const page = await db.printPage.findUnique({ where: { id: job.pageId } });
  return page?.active ? { job, page } : null;
}

export type WatchView = { title: string; status: string; text: string; color: string | null; percent: number | null; remainingMin: number | null; eta: string | null; camera: boolean };

export async function viewWatch(token: string): Promise<WatchView | null> {
  const w = await watched(token);
  const j = w && (await pageStatus(w.page)).jobs.find((x) => x.id === w.job.id);
  if (!j) return null;
  return { title: j.title, status: j.status, text: j.text, color: j.color, percent: j.percent, remainingMin: j.remainingMin, eta: j.remainingMin ? whenLabel(new Date(Date.now() + j.remainingMin * 60_000)) : j.doneAround, camera: j.status === "PRINTING" };
}

/** The newest photo of this print; undefined if there's nothing to see (not printing, or a bad link). */
export async function watchPhoto(token: string): Promise<Photo | null | undefined> {
  const w = await watched(token);
  return w?.job.status === "PRINTING" ? livePhoto(w.job.printerId) : undefined;
}

/** "l•••@gmail.com": enough to recognise. */
export const maskEmail = (e: string) => e.replace(/^(.)[^@]*/, "$1•••");

/** Emails the status page link to the address you set for the page. Once per print. */
export async function emailWatch(page: PrintPage, jobId: string) {
  if (!page.email) throw new PageError("There's no email set for this page yet.");
  const job = await db.machineJob.findFirst({ where: { id: jobId, pageId: page.id, status: { in: ["WAITING", "STARTING", "PRINTING"] } } });
  if (!job) throw new PageError("That print isn't running any more.");
  const dedupeKey = `print-watch:${job.id}`;
  await db.outboxJob.upsert({ where: { dedupeKey }, update: {}, create: { kind: "email", template: "print-watch", payload: JSON.stringify({ orderId: "", jobId: job.id }), dedupeKey } });
  return maskEmail(page.email);
}

export const watchPath = (jobId: string) => `/watch/${watchToken(jobId)}`;
