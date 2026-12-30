import "server-only";
import { db } from "@/lib/db";

/*
 * "The plate is clear", pressed in the admin: you looked, so the next print
 * goes without asking the camera. It's used up by the first thing that prints,
 * including something started on the printer itself, so it can never let a
 * print start on top of another one.
 */

const key = (printerId: string) => `plate-clear:${printerId}`;

/** `job` is what the printer last printed: if that changes, something has printed since you looked. */
export async function savePlateOk(printerId: string, job: string) {
  const value = JSON.stringify({ job, at: new Date().toISOString() });
  await db.setting.upsert({ where: { key: key(printerId) }, create: { key: key(printerId), value }, update: { value } });
}

export const forgetPlateOk = (printerId: string) => db.setting.deleteMany({ where: { key: key(printerId) } });

export async function plateOk(printerId: string, job?: string) {
  const row = await db.setting.findUnique({ where: { key: key(printerId) } });
  if (!row) return false;
  const saved = (JSON.parse(row.value) as { job: string }).job;
  if (!job || !saved || job === saved) return true;
  await forgetPlateOk(printerId);
  return false;
}
