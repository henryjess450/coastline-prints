import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { render, toPlainText } from "@react-email/render";
import { legal } from "@config/site";
import { tagged } from "@/lib/attribution";
import { AccountInvite } from "@/emails/AccountInvite";
import { BroadcastEmail } from "@/emails/Broadcast";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { emailCopy } from "@/lib/email/copy/server";
import { accountInviteEmail, broadcastEmail } from "@/lib/email/copy/defs/customers";

/**
 * Emails to customers that aren't about an order: news and coupon campaigns
 * (only to people who haven't opted out, each with an unsubscribe link), and
 * the "your account is ready" invite. Sent through the outbox, one job per
 * person, so a mail hiccup retries just that one.
 */

const sign = (customerId: string) => createHmac("sha256", `coastline-unsubscribe:${process.env.AUTH_SECRET ?? ""}`).update(customerId).digest("base64url").slice(0, 24);

export function unsubscribeUrl(customerId: string) {
  return `${appUrl()}/unsubscribe?c=${encodeURIComponent(customerId)}&t=${sign(customerId)}`;
}

export function unsubscribeTokenOk(customerId: string, token: string) {
  const a = Buffer.from(sign(customerId));
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Links to this site are tagged, so sales from the email show as "Email" under Sources. */
function broadcastLink(url: string, id: string) {
  const full = url.startsWith("/") ? `${appUrl()}${url}` : url;
  return full.startsWith(appUrl()) ? tagged(full, `broadcast-${id.slice(-6)}`) : url;
}

export type BroadcastInput = { subject: string; heading: string; body: string; linkUrl?: string | null; linkLabel?: string | null; code?: string | null };

/** Who a broadcast goes to: accounts that haven't unsubscribed. */
export const broadcastAudience = () => db.customer.findMany({ where: { emailOptOut: false }, select: { id: true } });

/** Saves the broadcast and queues one email per customer. Returns how many it's going to. */
export async function queueBroadcast(input: BroadcastInput) {
  const people = await broadcastAudience();
  const b = await db.broadcast.create({ data: { ...input, sentCount: people.length } });
  if (people.length) {
    await db.outboxJob.createMany({
      data: people.map((p) => ({ kind: "email", template: "broadcast", payload: JSON.stringify({ orderId: "", broadcastId: b.id, customerId: p.id }), dedupeKey: `broadcast:${b.id}:${p.id}` })),
    });
  }
  return { id: b.id, count: people.length };
}

/** One customer's copy. Null if they've unsubscribed since it was queued (then it's skipped). */
export async function buildBroadcastEmail(broadcastId: string, customerId: string): Promise<OutgoingEmail | null> {
  const [b, c] = await Promise.all([db.broadcast.findUnique({ where: { id: broadcastId } }), db.customer.findUnique({ where: { id: customerId } })]);
  if (!b || !c || c.emailOptOut) return null;
  return renderBroadcastEmail({ ...b, linkUrl: b.linkUrl ? broadcastLink(b.linkUrl, b.id) : b.linkUrl }, c.email, unsubscribeUrl(c.id));
}

/** One copy of a broadcast, from plain data (also used by the Admin > Emails preview). */
export async function renderBroadcastEmail(b: BroadcastInput, to: string, unsubscribe: string): Promise<OutgoingEmail> {
  const copy = await emailCopy(broadcastEmail, { subject: b.subject });
  const html = await render(<BroadcastEmail heading={b.heading} body={b.body} linkUrl={b.linkUrl} linkLabel={b.linkLabel} code={b.code} unsubscribeUrl={unsubscribe} mailingAddress={legal.mailingAddress} copy={copy} />);
  return { to, subject: copy.subject.trim() || b.subject, html, text: toPlainText(html) };
}

export async function buildInviteEmail(customerId: string, note?: string | null): Promise<OutgoingEmail | null> {
  const c = await db.customer.findUnique({ where: { id: customerId } });
  if (!c) return null;
  return renderInviteEmail(c.email, c.name, note);
}

/** The invite itself, from plain data (also used by the Admin > Emails preview). */
export async function renderInviteEmail(to: string, name: string | null, note?: string | null): Promise<OutgoingEmail> {
  const signInUrl = `${appUrl()}/account`;
  const copy = await emailCopy(accountInviteEmail, { firstName: name?.split(/\s+/)[0] ?? "", signInLink: signInUrl.replace(/^https?:\/\//, "") });
  const html = await render(<AccountInvite name={name} signInUrl={signInUrl} note={note} copy={copy} />);
  return { to, subject: copy.subject, html, text: toPlainText(html) };
}
