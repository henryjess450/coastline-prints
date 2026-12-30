import { db } from "@/lib/db";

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
