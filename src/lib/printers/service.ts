import "server-only";
import { db } from "@/lib/db";

/** Machines switched off in Admin > Printers, by printer id. */
export type PrinterService = Record<string, { reason: string; backOn: string | null; since: string }>;

const KEY = "printer-service";

export async function getPrinterService(): Promise<PrinterService> {
  const row = await db.setting.findUnique({ where: { key: KEY } }).catch(() => null);
  try {
    return row ? (JSON.parse(row.value) as PrinterService) : {};
  } catch {
    return {};
  }
}

/** `out` null puts it back in service. */
export async function setPrinterService(printerId: string, out: { reason: string; backOn: string | null } | null) {
  const all = await getPrinterService();
  if (out) all[printerId] = { ...out, since: all[printerId]?.since ?? new Date().toISOString() };
  else delete all[printerId];
  const value = JSON.stringify(all);
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

export async function isOutOfService(printerId: string) {
  return !!(await getPrinterService())[printerId];
}
