import "server-only";
import { render, toPlainText } from "@react-email/render";
import { privateSite } from "@config/private.server";
import { tagged } from "@/lib/attribution";
import { FirstOrderCoupon } from "@/emails/FirstOrderCoupon";
import type { OrderEmailData } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { emailCopy } from "@/lib/email/copy/server";
import { firstOrderCouponEmail } from "@/lib/email/copy/defs/customers";
import { db } from "@/lib/db";
import { money } from "@/lib/format";
import { formatCardNumber } from "./apply";

export type RewardCoupon = { amountCents: number; code: string; expiresAt: Date; saved: boolean };

/** Builds the first-order thank-you coupon email for this order and coupon. */
export async function buildRewardEmail(d: OrderEmailData, codeId: string): Promise<OutgoingEmail | null> {
  const c = await db.promoCode.findUnique({ where: { id: codeId } });
  if (!c) return null;
  return renderRewardEmail(d.customerName, d.customerEmail, { amountCents: c.amountCents ?? 0, code: c.code, expiresAt: c.expiresAt ?? new Date(), saved: !!c.ownerId });
}

/** The email itself, from plain data (also used by the Admin > Emails preview). */
export async function renderRewardEmail(customerName: string, to: string, c: RewardCoupon): Promise<OutgoingEmail> {
  const base = (process.env.APP_URL ?? "https://coastlineprints.ca").replace(/\/$/, "");
  const amount = money(c.amountCents);
  const useBy = c.expiresAt.toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Vancouver" });
  const redeemUrl = `${base}/redeem`;
  const copy = await emailCopy(firstOrderCouponEmail, { firstName: customerName.split(/\s+/)[0], amount, useBy, redeemLink: redeemUrl.replace(/^https?:\/\//, "") });
  const html = await render(<FirstOrderCoupon amount={amount} number={formatCardNumber(c.code)} saved={c.saved} orderUrl={tagged(`${base}/order`, "thank-you-coupon")} redeemUrl={redeemUrl} copy={copy} />);
  return { to, replyTo: privateSite.ownerEmail, subject: copy.subject, html, text: toPlainText(html) };
}
