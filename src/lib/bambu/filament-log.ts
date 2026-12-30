import "server-only";
import { pickup } from "@config/pickup";
import { db } from "@/lib/db";
import type { JobFilament } from "./jobs";
import { printerLive } from "./printer";

export type FilamentUse = { type: string; color: string | null; name: string; grams: number; prints: number };
export type FilamentMonth = { month: string; label: string; total: number; rows: FilamentUse[] };

type Spool = { type: string; color: string | null; name: string } | null;

/** How far the print is, or null while it isn't really printing (getting ready still shows the last print's number). */
export const livePercent = (live: { online: boolean; state: string; percent: number }) => (live.online && ["RUNNING", "PAUSE"].includes(live.state) ? Math.min(100, Math.max(0, live.percent)) : null);

/** The jobs that have used filament. */
const USED = ["DONE", "PRINTING", "FAILED", "CANCELLED"];

/** The part (0 to 1) of each job's filament that's used: all of it when done, so far while printing, up to where it stopped. */
async function usedPart<T extends { status: string; printerId: string; printedPercent: number | null }>(jobs: T[]) {
  const now = new Map<string, number | null>();
  for (const id of new Set(jobs.filter((j) => j.status === "PRINTING").map((j) => j.printerId))) now.set(id, await printerLive(id).then(livePercent, () => null));
  return (j: T) => (j.status === "DONE" ? 1 : Math.max(j.printedPercent ?? 0, j.status === "PRINTING" ? (now.get(j.printerId) ?? 0) : 0) / 100);
}

/** Every gram a print page has used, including the print that's running now. */
export async function filamentTotal(pageId: string) {
  const jobs = await db.machineJob.findMany({ where: { pageId, status: { in: USED } }, select: { status: true, printerId: true, printedPercent: true, grams: true } });
  const part = await usedPart(jobs);
  return Math.round(jobs.reduce((n, j) => n + (j.grams ?? 0) * part(j), 0));
}

/**
 * Grams of filament used per month, by spool (material + colour), from the
 * prints the site started, up to this moment for one that's printing. Prints
 * started on the printer itself aren't counted.
 */
export async function filamentByMonth(months = 3, now = new Date(), pageId?: string): Promise<FilamentMonth[]> {
  const shopMonth = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: pickup.timeZone, year: "numeric", month: "2-digit" }).format(d).slice(0, 7);
  const [y, mo] = shopMonth(now).split("-").map(Number);
  // A day early, so the first month's shop-time start is surely included; the month key decides where each print goes.
  const since = new Date(Date.UTC(y, mo - months, 0));
  const jobs = await db.machineJob.findMany({ where: { status: { in: USED }, updatedAt: { gte: since }, ...(pageId ? { pageId } : {}) }, select: { status: true, printerId: true, printedPercent: true, startedAt: true, finishedAt: true, grams: true, filaments: true, spools: true } });
  const byMonth = new Map<string, Map<string, FilamentUse>>();
  const part = await usedPart(jobs);
  for (const j of jobs) {
    const share = part(j);
    if (!share) continue;
    const month = shopMonth(j.finishedAt ?? (j.status === "PRINTING" ? now : (j.startedAt ?? now)));
    const rows = byMonth.get(month) ?? new Map<string, FilamentUse>();
    byMonth.set(month, rows);
    const filaments = JSON.parse(j.filaments) as JobFilament[];
    const spools = JSON.parse(j.spools ?? "[]") as Spool[];
    // One entry per filament in the file; files without a breakdown count all their grams on the first spool.
    const parts = filaments.length && filaments.some((f) => f.grams > 0) ? filaments.map((f) => ({ grams: f.grams, spool: spools[f.id - 1] ?? null, file: f })) : [{ grams: j.grams ?? 0, spool: spools[0] ?? null, file: filaments[0] ?? null }];
    for (const p of parts) {
      if (!p.grams) continue;
      const type = p.spool?.type || p.file?.type || "?";
      const color = p.spool?.color ?? p.file?.color ?? null;
      const key = `${type}|${color ?? ""}`;
      const row = rows.get(key) ?? { type, color, name: p.spool?.name || type, grams: 0, prints: 0 };
      row.grams += p.grams * share;
      row.prints += 1;
      rows.set(key, row);
    }
  }
  const out: FilamentMonth[] = [];
  for (let i = 0; i < months; i++) {
    const d = new Date(Date.UTC(y, mo - 1 - i, 15));
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const rows = [...(byMonth.get(month)?.values() ?? [])].map((r) => ({ ...r, grams: Math.round(r.grams) })).sort((a, b) => b.grams - a.grams);
    out.push({ month, label: d.toLocaleString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" }), total: rows.reduce((n, r) => n + r.grams, 0), rows });
  }
  return out;
}
