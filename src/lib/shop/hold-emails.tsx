import "server-only";
import { render, toPlainText } from "@react-email/render";
import { lightlab } from "@config/lightlab";
import { privateSite } from "@config/private.server";
import { accentFor, EmailLayout, H1, P, Paras, PillButton } from "@/emails/components/Layout";
import { db } from "@/lib/db";
import { emailCopy } from "@/lib/email/copy/server";
import { holdCustomerEmail, holdOwnerEmail } from "@/lib/email/copy/defs/lightlab";
import { appUrl } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { clock, dayParts, mapsUrl } from "./markets";

export const HOLD_EMAILS = ["stand-hold-customer", "stand-hold-owner"] as const;
export type HoldEmail = (typeof HOLD_EMAILS)[number];

/** Everything a hold email shows, loaded from the hold (or made up for the Admin > Emails preview). */
export type HoldEmailData = {
  name: string;
  email: string;
  phone: string | null;
  label: string;
  quantity: number;
  token: string;
  slotStart: string;
  slotEnd: string;
  market: { id: string; name: string; date: string; place: string | null; address: string | null };
};

/** The customer's "it's held" email, and the owner's heads-up. Null if the hold or market is gone (skipped). */
export async function buildHoldEmail(template: HoldEmail, holdId: string): Promise<OutgoingEmail | null> {
  const h = await db.standHold.findUnique({ where: { id: holdId } });
  const m = h ? await db.market.findUnique({ where: { id: h.marketId } }) : null;
  if (!h || !m) return null;
  return renderHoldEmail(template, {
    name: h.name,
    email: h.email,
    phone: h.phone,
    label: h.label,
    quantity: h.quantity,
    token: h.token,
    slotStart: h.slotStart,
    slotEnd: h.slotEnd,
    market: { id: m.id, name: m.name, date: m.date, place: m.place, address: m.address },
  });
}

export async function renderHoldEmail(template: HoldEmail, h: HoldEmailData): Promise<OutgoingEmail> {
  const m = h.market;
  const day = dayParts(m.date).long;
  const window = `${clock(h.slotStart)} to ${clock(h.slotEnd)}`;
  const what = `${h.quantity > 1 ? `${h.quantity} × ` : ""}${h.label}`;
  const accent = accentFor(true);
  const vars = { firstName: h.name.split(/\s+/)[0], name: h.name, what, item: h.label, market: m.name, window };

  if (template === "stand-hold-owner") {
    const copy = await emailCopy(holdOwnerEmail, vars);
    const html = await render(
      <EmailLayout brand="lightlab" preview={copy.subject} footerNote={copy.footer}>
        <H1>{copy.heading}</H1>
        <Paras text={copy.body} />
        <P muted>{[h.email, h.phone].filter(Boolean).join(" · ")}</P>
        <PillButton accent={accent} href={`${appUrl()}/lightlab/admin/markets/${m.id}/pack`}>
          {copy.button}
        </PillButton>
      </EmailLayout>,
    );
    return { to: privateSite.ownerEmail, replyTo: h.email, subject: copy.subject, html, text: toPlainText(html) };
  }

  const where = [m.place, m.address].filter(Boolean).join(", ");
  const copy = await emailCopy(holdCustomerEmail, { ...vars, place: where ? `, ${where}` : "", until: clock(h.slotEnd), lightlab: lightlab.name });
  const html = await render(
    <EmailLayout brand="lightlab" preview={copy.preview} footerNote={copy.footer}>
      <H1>{copy.heading}</H1>
      <Paras text={copy.where} />
      <P>
        <strong>
          {day}, {window}
        </strong>
      </P>
      <Paras muted text={copy.pay} />
      {m.address && (
        <PillButton accent={accent} href={mapsUrl([m.place, m.address].filter(Boolean).join(", "))}>
          {copy.button}
        </PillButton>
      )}
      <P muted>
        {copy.letGoBefore} <a href={`${appUrl()}/lightlab/hold/${h.token}`}>{copy.letGoLink}</a> {copy.letGoAfter}
      </P>
    </EmailLayout>,
  );
  return { to: h.email, replyTo: privateSite.ownerEmail, subject: copy.subject, html, text: toPlainText(html) };
}
