import "server-only";
import { pickup } from "@config/pickup";
import { db } from "@/lib/db";
import type { JobFilament } from "./jobs";

export type FilamentUse = { type: string; color: string | null; name: string; grams: number; prints: number };
export type FilamentMonth = { month: string; label: string; total: number; rows: FilamentUse[] };

type Spool = { type: string; color: string | null; name: string } | null;

/**
 * Grams of filament used per month, by spool (material + colour), from the
 * prints the site started that finished. Prints started on the printer itself
 * aren't counted.
 */
export async function filamentByMonth(months = 3, now = new Date(), pageId?: string): Promise<FilamentMonth[]> {
  const shopMonth = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: pickup.timeZone, year: "numeric", month: "2-digit" }).format(d).slice(0, 7);
  const [y, mo] = shopMonth(now).split("-").map(Number);
  // A day early, so the first month's shop-time start is surely included; the month key decides where each print goes.
  const since = new Date(Date.UTC(y, mo - months, 0));
  const jobs = await db.machineJob.findMany({ where: { status: "DONE", finishedAt: { gte: since }, ...(pageId ? { pageId } : {}) }, select: { finishedAt: true, grams: true, filaments: true, spools: true } });
  const byMonth = new Map<string, Map<string, FilamentUse>>();
  for (const j of jobs) {
    const month = shopMonth(j.finishedAt!);
    const rows = byMonth.get(month) ?? new Map<string, FilamentUse>();
    byMonth.set(month, rows);
    const filaments = JSON.parse(j.filaments) as JobFilament[];
    const spools = JSON.parse(j.spools ?? "[]") as Spool[];
    // One entry per filament in the file; files without a breakdown count all their grams on the first spool.
    const parts = filaments.length && filaments.some((f) => f.grams > 0) ? filaments.map((f) => ({ grams: f.grams, spool: spools[f.id - 1] ?? null, file: f })) : [{ grams: j.grams ?? 0, spool: spools[0] ?? null, file: filaments[0] ?? null }];
    for (const part of parts) {
      if (!part.grams) continue;
      const type = part.spool?.type || part.file?.type || "?";
      const color = part.spool?.color ?? part.file?.color ?? null;
      const key = `${type}|${color ?? ""}`;
      const row = rows.get(key) ?? { type, color, name: part.spool?.name || type, grams: 0, prints: 0 };
      row.grams += part.grams;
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
