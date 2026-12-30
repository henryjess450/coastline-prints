import "server-only";
import { pickup } from "@config/pickup";
import type { PrintPage } from "@/generated/prisma/client";
import { filamentByMonth } from "@/lib/bambu/filament-log";
import { shopTime } from "@/lib/bambu/window";
import { db } from "@/lib/db";

/*
 * How much of a page's allowance is used. A print counts once it's told to
 * print (waiting, printing or done). One that fails, is stopped or is removed
 * gives its turn back.
 */
export const COUNTS = ["WAITING", "STARTING", "PRINTING", "DONE"];

function month(now: Date) {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: pickup.timeZone, year: "numeric", month: "2-digit" }).format(now).slice(0, 7).split("-").map(Number);
  const first = (yy: number, mm: number) => shopTime(`${yy}-${String(mm).padStart(2, "0")}-01`, "00:00");
  const next = m === 12 ? ([y + 1, 1] as const) : ([y, m + 1] as const);
  const name = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-CA", { timeZone: pickup.timeZone, ...o }).format(d);
  return { start: first(y, m), label: name(first(y, m), { month: "long" }), resets: name(first(...next), { month: "long", day: "numeric" }) };
}

type Limits = Pick<PrintPage, "id" | "maxPrints" | "maxPerMonth">;

export async function usage(page: Limits, now = new Date()) {
  const m = month(now);
  const mine = { pageId: page.id };
  const [total, thisMonth, grams, months] = await Promise.all([
    db.machineJob.count({ where: { ...mine, status: { in: COUNTS } } }),
    db.machineJob.count({ where: { ...mine, status: { in: COUNTS }, approvedAt: { gte: m.start } } }),
    db.machineJob.aggregate({ where: { ...mine, status: "DONE" }, _sum: { grams: true } }),
    filamentByMonth(6, now, page.id),
  ]);
  return { total, thisMonth, maxPrints: page.maxPrints, maxPerMonth: page.maxPerMonth, month: m.label, resets: m.resets, grams: Math.round(grams._sum.grams ?? 0), gramsThisMonth: months[0]?.total ?? 0, months };
}

/** Prints being told to start right now, in order, so two at once can't both take the last turn. */
const claims = new Map<string, Set<string>>();

/** Why this page can't start another print, or null. `jobId` is the one about to start. */
export async function overLimit(page: Limits, jobId?: string, now = new Date()): Promise<string | null> {
  if (page.maxPrints === null && page.maxPerMonth === null) return null;
  const m = month(now);
  const used = await db.machineJob.findMany({ where: { pageId: page.id, status: { in: COUNTS }, ...(jobId ? { id: { not: jobId } } : {}) }, select: { id: true, approvedAt: true } });
  const ids = new Set(used.map((j) => j.id));
  let ahead = 0;
  for (const id of claims.get(page.id) ?? []) {
    if (id === jobId) break;
    if (!ids.has(id)) ahead++;
  }
  if (page.maxPrints !== null && used.length + ahead >= page.maxPrints) return page.maxPrints === 0 ? "Printing is switched off for this page." : page.maxPrints === 1 ? "You've used your one print." : `You've used all ${page.maxPrints} of your prints.`;
  const recent = used.filter((j) => j.approvedAt && j.approvedAt >= m.start).length;
  if (page.maxPerMonth !== null && recent + ahead >= page.maxPerMonth) return page.maxPerMonth === 0 ? "Printing is switched off for this page." : `You've used ${page.maxPerMonth === 1 ? "your one print" : `all ${page.maxPerMonth} prints`} for ${m.label}. You get more on ${m.resets}.`;
  return null;
}

/** Runs `go` for a job with its turn held, or returns why it can't. */
export async function withTurn<T>(page: Limits, jobId: string, go: () => Promise<T>): Promise<{ refused: string } | { result: T }> {
  const line = claims.get(page.id) ?? new Set<string>();
  claims.set(page.id, line);
  if (line.has(jobId)) return { refused: "That print is already starting." };
  line.add(jobId);
  try {
    const refused = await overLimit(page, jobId);
    return refused ? { refused } : { result: await go() };
  } finally {
    line.delete(jobId);
  }
}
