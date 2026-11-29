"use server";
import { revalidatePath } from "next/cache";
import { printers } from "@config/printers";
import { requireAdmin } from "@/lib/admin/auth";
import { logError } from "@/lib/api";
import { savePlateRef, savePlateSettings, type PlateArea } from "@/lib/bambu/camera";
import { approveJob, checkApprovalToken, declineJob, goJob, prepareOrderJobs, startOrderPrint, startWaitingNow, type ApproveResult } from "@/lib/bambu/jobs";
import { controlPrinter } from "@/lib/bambu/printer";
import { db } from "@/lib/db";
import { setPrinterService } from "@/lib/printers/service";

/* Admin > Print now, and the one-tap page from the "print this?" email. */

const PATH = "/admin/print-now";
const err = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function setServiceAction(printerId: string, out: { reason: string; backOn: string | null } | null) {
  await requireAdmin();
  if (!printers.some((p) => p.id === printerId)) return { ok: false, error: "Unknown printer." };
  await setPrinterService(printerId, out ? { reason: out.reason.trim().slice(0, 200), backOn: out.backOn?.trim().slice(0, 40) || null } : null);
  // Waiting prints on it stay waiting; they can't start while it's out.
  revalidatePath(PATH);
  revalidatePath("/admin/queues");
  return { ok: true };
}

export async function goAction(jobId: string, amsMapping: number[], opts: { anyTime: boolean; plateConfirmed: boolean }): Promise<ApproveResult> {
  await requireAdmin();
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  const r = job?.status === "WAITING" ? await startWaitingNow(jobId, opts) : await goJob(jobId, amsMapping, opts);
  revalidatePath(PATH);
  return r;
}

export async function declineAction(jobId: string) {
  await requireAdmin();
  await declineJob(jobId);
  revalidatePath(PATH);
}

export async function prepareNowAction(orderItemId: string) {
  await requireAdmin();
  try {
    const n = await prepareOrderJobs({ orderItemId });
    revalidatePath(PATH);
    return n ? { ok: true } : { ok: false, error: "It's already prepared, or not a paid order on this printer." };
  } catch (e) {
    logError("machine:prepare-now", e);
    return { ok: false, error: err(e) };
  }
}

/** "Start 3D print" on an order's page. */
export async function startOrderPrintAction(orderId: string): Promise<ApproveResult> {
  await requireAdmin();
  try {
    const r = await startOrderPrint(orderId);
    revalidatePath(PATH);
    revalidatePath(`/admin/orders/${orderId}`);
    return r;
  } catch (e) {
    logError("machine:start-order", e);
    return { ok: false, error: err(e) };
  }
}

export async function controlAction(printerId: string, command: "pause" | "resume" | "stop") {
  await requireAdmin();
  try {
    await controlPrinter(printerId, command);
    if (command === "stop") await db.machineJob.updateMany({ where: { printerId, status: "PRINTING" }, data: { status: "CANCELLED", finishedAt: new Date() } });
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: err(e) };
  }
}

export async function saveEmptyPlateAction(printerId: string) {
  await requireAdmin();
  try {
    await savePlateRef(printerId);
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: err(e) };
  }
}

export async function savePlateAreaAction(printerId: string, area: PlateArea, tolerance: number) {
  await requireAdmin();
  const clamp = (v: number) => Math.min(1, Math.max(0, Number(v) || 0));
  try {
    await savePlateSettings(printerId, { x: clamp(area.x), y: clamp(area.y), w: Math.max(0.05, clamp(area.w)), h: Math.max(0.05, clamp(area.h)) }, Math.min(0.5, Math.max(0.005, Number(tolerance) || 0.03)));
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: err(e) };
  }
}

// ── From the email link (no admin login: the link's token is the key) ──

export async function emailApproveAction(jobId: string, token: string, amsMapping: number[], plateConfirmed: boolean): Promise<ApproveResult> {
  if (!checkApprovalToken(jobId, token)) return { ok: false, error: "This link isn't valid." };
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (job?.status === "WAITING") return startWaitingNow(jobId, { plateConfirmed });
  return approveJob(jobId, amsMapping, { plateConfirmed });
}

export async function emailDeclineAction(jobId: string, token: string) {
  if (!checkApprovalToken(jobId, token)) return { ok: false };
  return { ok: await declineJob(jobId) };
}
