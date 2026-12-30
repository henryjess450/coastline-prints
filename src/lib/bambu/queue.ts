import { onDemand } from "@config/printers";
import { db } from "@/lib/db";
import { isIdle, type PrinterLive } from "./printer";
import { checkWindow } from "./window";

/* The line of prints waiting for the printer, and moving them around in it. */

type Queued = { id: string; source: string; queuePos: number | null; approvedAt: Date | null };
export type QueueMove = "first" | "up" | "down";

/**
 * Your order for the ones you've put in order. Anything newer joins by the
 * usual rule: paid orders and your own files go ahead of prints from print
 * pages (after the ones already in line), and print pages go last.
 */
export function inLine<T extends Queued>(jobs: T[]): T[] {
  const line = jobs.filter((j) => j.queuePos !== null).sort((a, b) => a.queuePos! - b.queuePos!);
  const fresh = jobs.filter((j) => j.queuePos === null).sort((a, b) => (a.approvedAt?.getTime() ?? 0) - (b.approvedAt?.getTime() ?? 0));
  for (const j of fresh) {
    if (j.source === "page") line.push(j);
    else line.splice(line.findLastIndex((x) => x.source !== "page") + 1, 0, j);
  }
  return line;
}

export const waitingInLine = async (printerId?: string) => inLine(await db.machineJob.findMany({ where: { status: "WAITING", ...(printerId ? { printerId } : {}) } }));

/** Moves a waiting print in its printer's line. False if it isn't waiting any more. */
export async function moveInLine(jobId: string, to: QueueMove) {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (job?.status !== "WAITING") return false;
  const ids = (await waitingInLine(job.printerId)).map((j) => j.id);
  const from = ids.indexOf(jobId);
  if (from < 0) return false;
  ids.splice(from, 1);
  ids.splice(to === "first" ? 0 : Math.max(0, from + (to === "up" ? -1 : 1)), 0, jobId);
  await db.$transaction(ids.map((id, queuePos) => db.machineJob.updateMany({ where: { id, status: "WAITING" }, data: { queuePos } })));
  return true;
}

// ── When each one should be done ─────────────────────────────────────────

type Timed = { id: string; source: string; printSeconds: number | null; startAfter: Date | null; anyTime: boolean };
export type Forecast = Map<string, { startsAt: Date; doneAt: Date }>;
/** Someone has to take the last print off before the next one starts. */
const CLEAR_MS = 10 * 60_000;
const FIVE = 5 * 60_000;

/** Plays the line forward from `free`, starting whatever startNext would. A print with no estimate is left out. */
export function forecast(line: Timed[], free: Date): Forecast {
  const out: Forecast = new Map();
  let at = free;
  let left = line.filter((j) => j.printSeconds);
  const soonest = (j: Timed) => {
    const from = j.startAfter && j.startAfter > at ? j.startAfter : at;
    if (j.anyTime || j.source === "upload") return from;
    const w = checkWindow(j.printSeconds!, from);
    return w.ok ? from : w.reason === "too-long" ? null : w.startAt;
  };
  while (left.length) {
    let next: { j: Timed; startsAt: Date } | null = null;
    for (const j of left) {
      const startsAt = soonest(j);
      if (startsAt && (!next || startsAt < next.startsAt)) next = { j, startsAt };
    }
    if (!next) break;
    const { j, startsAt } = next;
    const end = startsAt.getTime() + j.printSeconds! * 1000 + onDemand.bufferMin * 60_000;
    // To the nearest five minutes: it's a guess, and it shouldn't tick along with the clock.
    out.set(j.id, { startsAt, doneAt: new Date(Math.round(end / FIVE) * FIVE) });
    at = new Date(end + CLEAR_MS);
    left = left.filter((x) => x !== j);
  }
  return out;
}

/** The forecast for a printer's line now. Empty when nobody can say: it's off, or waiting for the plate to be cleared. */
export async function queueForecast(printerId: string, live: PrinterLive, line?: Awaited<ReturnType<typeof waitingInLine>>): Promise<Forecast> {
  const waiting = line ?? (await waitingInLine(printerId));
  if (!waiting.length || !live.online || waiting.some((j) => j.error?.startsWith("Waiting for a clear build plate"))) return new Map();
  const now = Date.now();
  const running = await db.machineJob.findFirst({ where: { printerId, status: { in: ["STARTING", "PRINTING"] } } });
  let free = now;
  if (running || !isIdle(live)) {
    const guess = running?.printSeconds ? (running.startedAt?.getTime() ?? now) + running.printSeconds * 1000 : now;
    free = Math.max(now, !isIdle(live) && live.remainingMin > 0 ? now + live.remainingMin * 60_000 : guess) + CLEAR_MS;
  }
  return forecast(waiting, new Date(free));
}
