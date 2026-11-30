import "server-only";
import { render, toPlainText } from "@react-email/render";
import { onDemand, printers } from "@config/printers";
import { privateSite } from "@config/private.server";
import { PlateBlocked, PrintApproval, PrintProblem, type PrintApprovalData } from "@/emails/PrintApproval";
import { getEffectiveConfig } from "@/lib/config/effective";
import { emailCopy } from "@/lib/email/copy/server";
import { plateBlockedEmail, printApprovalEmail, printProblemEmail } from "@/lib/email/copy/defs/printers";
import { appUrl } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { db } from "@/lib/db";
import { approvalUrl, suggestSlot, type JobFilament } from "./jobs";
import { printerLive, type AmsSlot } from "./printer";
import { checkWindow, clockLabel, durationLabel, shopTime, whenLabel } from "./window";

export type ApprovalInput = {
  jobId: string;
  title: string;
  printerId: string;
  status: string;
  error: string | null;
  printSeconds: number;
  filaments: JobFilament[];
  /** What the customer ordered, to suggest a spool. */
  want: { type: string; color: string; name: string } | null;
  slots: AmsSlot[];
  now?: Date;
};

/** Loads a job and the live AMS, then renders. Null if the job is gone or already answered. */
export async function buildApprovalEmail(jobId: string): Promise<OutgoingEmail | null> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || !["ASK", "NEEDS_FILE"].includes(job.status)) return null;
  const item = job.orderItemId ? await db.orderItem.findUnique({ where: { id: job.orderItemId } }) : null;
  let want: ApprovalInput["want"] = null;
  if (item) {
    const cfg = await getEffectiveConfig();
    const c = cfg.materials.find((m) => m.id === item.material)?.colors.find((x) => x.id === item.colorId);
    want = { type: item.material, color: c?.hex ?? "#888888", name: `${item.colorName} ${item.material}` };
  }
  const live = await printerLive(job.printerId, 4000);
  return renderApprovalEmail({
    jobId: job.id,
    title: job.title,
    printerId: job.printerId,
    status: job.status,
    error: job.error,
    printSeconds: job.printSeconds ?? 0,
    filaments: JSON.parse(job.filaments) as JobFilament[],
    want,
    slots: live.online ? live.slots : [],
  });
}

export async function renderApprovalEmail(i: ApprovalInput): Promise<OutgoingEmail> {
  const now = i.now ?? new Date();
  const w = checkWindow(i.printSeconds, now);
  const startAt = !w.ok && w.reason !== "too-long" ? w.startAt : now;
  const endsAt = w.ok ? w.endsAt : w.reason !== "too-long" ? w.endsAt : now;
  const cutoff = w.ok ? shopTime(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Vancouver" }).format(now), onDemand.mustEndBy) : w.cutoff;
  const copy = await emailCopy(printApprovalEmail, {
    title: i.title,
    printer: printers.find((p) => p.id === i.printerId)?.shortName ?? i.printerId,
    duration: i.printSeconds ? durationLabel(i.printSeconds) : "an unknown time",
    endsAt: whenLabel(endsAt, now),
    startAt: whenLabel(startAt, now),
    cutoff: clockLabel(cutoff),
    colour: i.want?.name ?? "no particular colour",
    error: i.error ?? "",
  });
  const single = i.filaments.length <= 1;
  const loaded = i.slots.filter((s) => !s.empty);
  const best = i.want ? suggestSlot(i.want, loaded) : null;
  const d: PrintApprovalData = {
    needsFile: i.status === "NEEDS_FILE",
    tomorrow: !w.ok && w.reason !== "too-long",
    slots: single ? loaded.map((s) => ({ label: s.label, name: s.name, color: s.color ?? "#cccccc", href: approvalUrl(i.jobId, s.index), suggested: s.index === best })) : [],
    chooseHref: !single || !loaded.length ? approvalUrl(i.jobId) : null,
    declineHref: `${approvalUrl(i.jobId)}&no=1`,
    adminHref: `${appUrl()}/admin/print-now`,
  };
  const html = await render(<PrintApproval d={d} copy={copy} />);
  return { to: privateSite.ownerEmail, subject: d.needsFile ? copy.subjectNeedsFile : copy.subject, html, text: toPlainText(html) };
}

/** "Clear the plate" to the owner, while the print is still waiting. */
export async function buildPlateBlockedEmail(jobId: string): Promise<OutgoingEmail | null> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "WAITING") return null;
  return renderPlateBlockedEmail({ title: job.title, printerId: job.printerId, reason: (job.error ?? "").replace(/^Waiting for a clear build plate\.\s*/, "") });
}

export async function renderPlateBlockedEmail(i: { title: string; printerId: string; reason: string }): Promise<OutgoingEmail> {
  const copy = await emailCopy(plateBlockedEmail, { title: i.title, printer: printers.find((p) => p.id === i.printerId)?.shortName ?? i.printerId, reason: i.reason });
  const html = await render(<PlateBlocked adminHref={`${appUrl()}/admin/print-now`} copy={copy} />);
  return { to: privateSite.ownerEmail, subject: copy.subject, html, text: toPlainText(html) };
}

export type ProblemKind = "failed" | "error" | "stuck" | "offline";
const KIND = { failed: "", error: "Error", stuck: "Stuck", offline: "Offline" } as const;

/** "Print problem" to the owner. Built from what was saved when the problem was seen. */
export async function buildPrintProblemEmail(jobId: string, kind: ProblemKind, detail: string, percent: number): Promise<OutgoingEmail | null> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  if (!job) return null;
  return renderPrintProblemEmail({ title: job.title, printerId: job.printerId, kind, detail, percent });
}

export async function renderPrintProblemEmail(i: { title: string; printerId: string; kind: ProblemKind; detail: string; percent: number }): Promise<OutgoingEmail> {
  const copy = await emailCopy(printProblemEmail, { title: i.title, printer: printers.find((p) => p.id === i.printerId)?.shortName ?? i.printerId, detail: i.detail, percent: `${i.percent}%` });
  const k = KIND[i.kind];
  const subject = copy[`subject${k}`];
  const html = await render(<PrintProblem adminHref={`${appUrl()}/admin/print-now`} subject={subject} heading={copy[`heading${k}`]} body={copy[`body${k}`]} button={copy.button} />);
  return { to: privateSite.printAlertEmail, subject, html, text: toPlainText(html) };
}
