import "server-only";
import { createSignInLink } from "@/lib/account/link";
import { logError } from "@/lib/api";
import { db } from "@/lib/db";
import { buildEmail, EMAIL_TEMPLATES, type EmailTemplate } from "@/lib/email/build";
import { loadOrderEmailData } from "@/lib/email/data";
import { getMailer, PermanentEmailError, type Mailer } from "@/lib/email/transport";
import { buildGiftEmail } from "@/lib/giftcards/emails";
import { buildRewardEmail } from "@/lib/codes/reward-email";
import { GIFT_EMAIL_TEMPLATES, loadGiftData, type GiftEmailTemplate } from "@/lib/giftcards/server";
import { printCodeSlip, printOrderReceipt, printScanStub, printStandSlip } from "@/lib/receipt/print";
import { STAND_SLIPS, type StandSlip } from "@/lib/receipt/stand";
import { quietUntil } from "@/lib/receipt/quiet";
import { findOrCreateSquareCustomer, updateSquareCustomer } from "@/lib/square/customers";
import { profileFor } from "@/lib/account/profile";
import { money } from "@/lib/format";
import { postDiscordNewOrder } from "./discord";
import type { PushMessage } from "./push";

/**
 * Durable notification queue. Jobs are written in the same transaction as
 * the order (or status change), then sent here with retries, so a mail
 * outage delays an email but never loses it or the order.
 */

export const MAX_ATTEMPTS = 8;
/** Minutes to wait after attempt n fails (n = 1, 2, ...). */
const BACKOFF_MIN = [1, 5, 15, 60, 180, 360, 720];
/** A claimed job is locked for this long; if the process dies mid-send it becomes retryable. */
const LEASE_MS = 10 * 60_000;

export function backoffMs(attempts: number) {
  return BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)] * 60_000;
}

type Payload = { orderId: string; productId?: string; variantId?: string; left?: number; requestId?: string; checkoutId?: string; giftId?: string; codeId?: string; customerId?: string; broadcastId?: string; note?: string | null; test?: boolean; signIn?: boolean; slip?: string; marketId?: string | null; commissionId?: string; holdId?: string; jobId?: string; hours?: string; message?: PushMessage };

let running: Promise<ProcessResult> | null = null;
export type ProcessResult = { sent: number; failed: number; retrying: number };

/** Sends due jobs. Overlapping calls in one process share a single run. */
export function processOutbox(opts: { limit?: number; mailer?: Mailer; now?: Date } = {}): Promise<ProcessResult> {
  running ??= run(opts).finally(() => {
    running = null;
  });
  return running;
}

async function run({ limit = 25, mailer, now = new Date() }: { limit?: number; mailer?: Mailer; now?: Date }): Promise<ProcessResult> {
  const result: ProcessResult = { sent: 0, failed: 0, retrying: 0 };
  const due = await db.outboxJob.findMany({
    where: { status: { in: ["PENDING", "SENDING"] }, nextAttemptAt: { lte: now } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  for (const job of due) {
    // A new order's ticket overnight waits for the morning (receiptQuietHours); it isn't an attempt.
    const morning = isAutoReceipt(job) ? quietUntil(now) : null;
    if (morning) {
      await db.outboxJob.updateMany({ where: { id: job.id, status: { in: ["PENDING", "SENDING"] } }, data: { status: "PENDING", nextAttemptAt: morning } });
      continue;
    }
    // A notification hours late is only confusing (it's in the admin anyway).
    if (job.kind === "push" && now.getTime() - job.createdAt.getTime() > 2 * 60 * 60_000) {
      await db.outboxJob.updateMany({ where: { id: job.id }, data: { status: "SENT", lastError: "Too old to send." } });
      continue;
    }
    // Claim with a conditional update so two workers can never send the same job.
    const claimed = await db.outboxJob.updateMany({
      where: { id: job.id, status: { in: ["PENDING", "SENDING"] }, nextAttemptAt: { lte: now } },
      data: { status: "SENDING", attempts: { increment: 1 }, nextAttemptAt: new Date(now.getTime() + LEASE_MS) },
    });
    if (claimed.count !== 1) continue;
    const attempts = job.attempts + 1;

    try {
      await deliver(job.kind, job.template, JSON.parse(job.payload) as Payload, job.id, mailer);
      await db.outboxJob.update({ where: { id: job.id }, data: { status: "SENT", sentAt: new Date(), lastError: null } });
      result.sent++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const permanent = err instanceof PermanentEmailError || err instanceof UnknownJobError;
      if (permanent || attempts >= MAX_ATTEMPTS) {
        await db.outboxJob.update({ where: { id: job.id }, data: { status: "FAILED", lastError: message.slice(0, 1000) } });
        logError(`outbox:${job.template}:gave-up`, err);
        result.failed++;
      } else {
        await db.outboxJob.update({
          where: { id: job.id },
          data: { status: "PENDING", lastError: message.slice(0, 1000), nextAttemptAt: new Date(now.getTime() + backoffMs(attempts)) },
        });
        logError(`outbox:${job.template}:attempt-${attempts}`, err);
        result.retrying++;
      }
    }
  }
  return result;
}

class UnknownJobError extends Error {}

/** The ticket queued by a new order (not a reprint the owner asked for, which prints right away). */
const isAutoReceipt = (job: { kind: string; template: string; dedupeKey: string | null }) => job.kind === "print" && job.template === "order-receipt" && !!job.dedupeKey?.endsWith(":order-receipt");

async function deliver(kind: string, template: string, payload: Payload, jobId: string, mailer?: Mailer) {
  if (kind === "square" && template === "account-sync") {
    // A new account: find or create them in Square (never a duplicate), using their details from any order.
    const account = await db.customer.findUnique({ where: { id: payload.customerId ?? "" } });
    if (!account) throw new UnknownJobError(`Account ${payload.customerId} not found`);
    if (account.squareCustomerId) return;
    const profile = await profileFor(account);
    const id = await findOrCreateSquareCustomer({ name: profile.name, email: account.email, phone: profile.phone });
    await db.customer.update({ where: { id: account.id }, data: { squareCustomerId: id } });
    return;
  }
  if (kind === "square" && template === "account-update") {
    // They changed their details in settings: update their Square customer (never a duplicate).
    const account = await db.customer.findUnique({ where: { id: payload.customerId ?? "" } });
    if (!account) throw new UnknownJobError(`Account ${payload.customerId} not found`);
    const profile = await profileFor(account);
    const id = await updateSquareCustomer({ name: profile.name, email: account.email, phone: profile.phone, squareCustomerId: account.squareCustomerId });
    if (id !== account.squareCustomerId) await db.customer.update({ where: { id: account.id }, data: { squareCustomerId: id } });
    return;
  }
  if (kind === "square") {
    if (template !== "customer-sync") throw new UnknownJobError(`Unknown Square job ${template}`);
    const order = await db.order.findUnique({ where: { id: payload.orderId } });
    if (!order) throw new UnknownJobError(`Order ${payload.orderId} not found`);
    if (order.squareCustomerId) return;
    const id = await findOrCreateSquareCustomer({ name: order.customerName, email: order.customerEmail, phone: order.customerPhone });
    await db.order.update({ where: { id: order.id }, data: { squareCustomerId: id } });
    return;
  }
  if (kind === "print") {
    if (template === "code-slip") return printCodeSlip(payload.codeId!);
    if (template === "scan-stub") return printScanStub(payload.orderId, payload.note ?? "");
    if (template === "stand-slip") {
      if (!STAND_SLIPS.includes(payload.slip as StandSlip)) throw new UnknownJobError(`Unknown slip ${payload.slip}`);
      return printStandSlip(payload.orderId, payload.slip as StandSlip, payload.marketId);
    }
    if (template !== "order-receipt") throw new UnknownJobError(`Unknown print template ${template}`);
    return printOrderReceipt(payload.orderId, { test: payload.test });
  }
  if (kind === "email" && (GIFT_EMAIL_TEMPLATES as readonly string[]).includes(template)) {
    const gift = await loadGiftData(payload.giftId ?? "");
    if (!gift) throw new UnknownJobError(`Gift purchase ${payload.giftId} not found`);
    return (mailer ?? getMailer()).send(await buildGiftEmail(template as GiftEmailTemplate, gift), jobId);
  }
  if (kind === "email" && (template === "broadcast" || template === "account-invite")) {
    // News, coupon campaigns and account invites (skipped if they've unsubscribed since).
    const { buildBroadcastEmail, buildInviteEmail } = await import("@/lib/broadcast");
    const email = template === "broadcast" ? await buildBroadcastEmail(payload.broadcastId ?? "", payload.customerId ?? "") : await buildInviteEmail(payload.customerId ?? "", payload.note);
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && (template === "lightlab-stock-alert" || template === "lightlab-back-in-stock")) {
    // LightLab: running-low alerts to the owner, and "it's back" to shoppers (skipped if no longer true).
    const { buildRestockEmail, buildStockAlertEmail } = await import("@/lib/shop/emails");
    const email = template === "lightlab-stock-alert" ? await buildStockAlertEmail(payload) : await buildRestockEmail(payload);
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && template.startsWith("stand-hold-")) {
    // LightLab stand holds: "it's held" to the customer, a heads-up to the owner.
    const { buildHoldEmail, HOLD_EMAILS } = await import("@/lib/shop/hold-emails");
    if (!(HOLD_EMAILS as readonly string[]).includes(template)) throw new UnknownJobError(`Unknown hold email ${template}`);
    const email = await buildHoldEmail(template as (typeof HOLD_EMAILS)[number], payload.holdId ?? "");
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && template.startsWith("commission-")) {
    // LightLab "Make me a lamp" requests: to the customer and the owner.
    const { buildCommissionEmail, COMMISSION_EMAILS } = await import("@/lib/commissions/emails");
    if (!(COMMISSION_EMAILS as readonly string[]).includes(template)) throw new UnknownJobError(`Unknown commission email ${template}`);
    const email = await buildCommissionEmail(template as (typeof COMMISSION_EMAILS)[number], payload.commissionId ?? "");
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && (template === "print-approval" || template === "plate-blocked")) {
    // "Print this?" / "clear the plate" to the owner. Skipped once it no longer applies.
    const { buildApprovalEmail, buildPlateBlockedEmail } = await import("@/lib/bambu/approval-email");
    const email = template === "print-approval" ? await buildApprovalEmail(payload.jobId ?? "") : await buildPlateBlockedEmail(payload.jobId ?? "");
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && template === "print-problem") {
    const { buildPrintProblemEmail } = await import("@/lib/bambu/approval-email");
    const p = payload as unknown as { jobId?: string; kind?: "failed" | "error" | "stuck" | "offline"; detail?: string; percent?: number };
    const email = await buildPrintProblemEmail(p.jobId ?? "", p.kind ?? "failed", p.detail ?? "", p.percent ?? 0);
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && (template === "print-watch" || template === "print-started")) {
    // A print page's "Email me with a status page", or their queued print started.
    const { buildWatchEmail } = await import("@/lib/pages/watch-email");
    const email = await buildWatchEmail(payload.jobId ?? "", template === "print-started");
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && template === "print-finished") {
    const { buildFinishedEmail } = await import("@/lib/pages/watch-email");
    const email = await buildFinishedEmail(payload.jobId ?? "");
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && template === "colour-in") {
    const { buildColourInEmail } = await import("@/lib/pages/watch-email");
    const email = await buildColourInEmail((payload as unknown as { requestId?: string }).requestId ?? "");
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && template === "review-request") {
    // Skipped (not failed) if the order was moved back, they opted out, or the review link was removed.
    const { buildReviewEmail } = await import("@/lib/reviews");
    const email = await buildReviewEmail(payload.orderId);
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "email" && template === "etransfer-instructions") {
    // Skipped (not failed) once the order is paid or cancelled: they don't need it any more.
    const { buildEtransferEmail } = await import("@/lib/payments/etransfer.server");
    const email = await buildEtransferEmail(payload.checkoutId ?? "");
    if (email) await (mailer ?? getMailer()).send(email, jobId);
    return;
  }
  if (kind === "push" && template === "push") {
    const { deliverPush } = await import("./push");
    if (payload.message) await deliverPush(payload.message);
    return;
  }
  const data = await loadOrderEmailData(payload.orderId);
  if (!data) throw new UnknownJobError(`Order ${payload.orderId} not found`);

  if (kind === "push") {
    if (template !== "push-new-order") throw new UnknownJobError(`Unknown notification ${template}`);
    const { deliverPush } = await import("./push");
    await deliverPush({ title: `New order ${data.orderNumber}`, body: `${data.customerName} · ${money(data.totalCents)}`, url: `/admin/orders/${payload.orderId}`, tag: `order-${payload.orderId}` });
    return;
  }
  if (kind === "discord") {
    if (template !== "discord-new-order") throw new UnknownJobError(`Unknown Discord template ${template}`);
    return postDiscordNewOrder(data);
  }
  if (kind === "email" && template === "first-order-coupon") {
    const email = await buildRewardEmail(data, payload.codeId ?? "");
    if (!email) throw new UnknownJobError(`Coupon ${payload.codeId} not found`);
    return (mailer ?? getMailer()).send(email, jobId);
  }
  if (kind === "email" && (EMAIL_TEMPLATES as readonly string[]).includes(template)) {
    // Orders taken at the register: the receipt's button signs them in (a fresh link each send).
    const signInUrl = payload.signIn && data.customerEmail ? await createSignInLink(data.customerEmail, new URL(data.links.confirmation).pathname) : undefined;
    const email = await buildEmail(template as EmailTemplate, data, { note: payload.note, signInUrl, hours: payload.hours });
    return (mailer ?? getMailer()).send(email, jobId);
  }
  throw new UnknownJobError(`Unknown job ${kind}/${template}`);
}

/** Retry a failed job now (used by the admin dashboard). */
export async function retryJob(id: string) {
  await db.outboxJob.update({ where: { id }, data: { status: "PENDING", nextAttemptAt: new Date(), attempts: 0 } });
}
