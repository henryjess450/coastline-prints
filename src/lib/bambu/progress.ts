import "server-only";
import { db } from "@/lib/db";
import { printerLive } from "./printer";

/** What a customer may see about their order on the printer: no file names, slots or printer details. */
export type PrintProgress = {
  /** Prints for the order on a connected printer, and how many have finished. */
  total: number;
  done: number;
  /** The one printing right now. */
  printing: { percent: number; remainingMin: number; paused: boolean } | null;
  /** Queued: the soonest a waiting print is set to start (ISO), when it has a set time. */
  nextStart: string | null;
};

const SKIP = ["DECLINED", "CANCELLED", "FAILED"];

/** Live progress for an order's prints, or null when none of it goes through a connected printer. */
export async function orderPrintProgress(orderId: string): Promise<PrintProgress | null> {
  const jobs = await db.machineJob.findMany({ where: { orderId, status: { notIn: SKIP } }, select: { status: true, printerId: true, startAfter: true } });
  if (!jobs.length) return null;
  const now = jobs.find((j) => j.status === "PRINTING" || j.status === "STARTING");
  let printing: PrintProgress["printing"] = null;
  if (now) {
    const live = await printerLive(now.printerId, 1500).catch(() => null);
    const running = live?.online && ["RUNNING", "PAUSE", "PREPARE"].includes(live.state);
    printing = { percent: running ? Math.min(100, Math.max(0, live.percent)) : 0, remainingMin: running ? live.remainingMin : 0, paused: live?.state === "PAUSE" };
  }
  const starts = jobs.filter((j) => j.status === "WAITING" && j.startAfter && j.startAfter > new Date()).map((j) => j.startAfter!.getTime());
  return { total: jobs.length, done: jobs.filter((j) => j.status === "DONE").length, printing, nextStart: starts.length ? new Date(Math.min(...starts)).toISOString() : null };
}
