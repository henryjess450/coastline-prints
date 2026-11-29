import "server-only";
import { Text } from "@react-email/components";
import { render, toPlainText } from "@react-email/render";
import { lightlab } from "@config/lightlab";
import { privateSite } from "@config/private.server";
import { accentFor, EmailLayout, H1, P, Paras, PillButton } from "@/emails/components/Layout";
import { db } from "@/lib/db";
import { emailCopy } from "@/lib/email/copy/server";
import { commissionAcceptedEmail, commissionDeclinedEmail, commissionNewEmail, commissionQuoteEmail, commissionReceivedEmail } from "@/lib/email/copy/defs/lightlab";
import { fill } from "@/lib/email/copy/types";
import { appUrl } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { money } from "@/lib/format";
import { commissionPhotos, commissionUrl } from "./server";

export const COMMISSION_EMAILS = ["commission-received", "commission-new", "commission-quote", "commission-accepted", "commission-declined"] as const;
export type CommissionEmail = (typeof COMMISSION_EMAILS)[number];

/** The parts of a commission its emails show (a LampCommission row fits). */
export type CommissionEmailData = {
  id: string;
  token: string;
  status: string;
  name: string;
  email: string;
  phone: string;
  idea: string;
  shade: string;
  neededBy: string;
  photos: string;
  quoteCents: number | null;
  quoteNote: string;
};

/** Null when it no longer applies (e.g. a quote email for a request that's since closed): skipped, not failed. */
export async function buildCommissionEmail(template: CommissionEmail, commissionId: string): Promise<OutgoingEmail | null> {
  const c = await db.lampCommission.findUnique({ where: { id: commissionId } });
  if (!c) return null;
  return renderCommissionEmail(template, c);
}

export async function renderCommissionEmail(template: CommissionEmail, c: CommissionEmailData): Promise<OutgoingEmail | null> {
  const accent = accentFor(true);
  const page = `${appUrl()}${commissionUrl(c.token)}`;
  const admin = `${appUrl()}/lightlab/admin/commissions#${c.id}`;
  const vars = { firstName: c.name.split(/\s+/)[0], name: c.name, lightlab: lightlab.name, quote: c.quoteCents != null ? money(c.quoteCents) : "" };
  const toCustomer = (subject: string, footer: string, body: React.ReactNode) => send(c.email, subject, footer, body, privateSite.ownerEmail);
  const toOwner = (subject: string, footer: string, body: React.ReactNode) => send(privateSite.ownerEmail, subject, footer, body, c.email);
  const idea = <Text style={{ margin: "0 0 14px", padding: "12px 14px", borderRadius: 12, background: "#f4f4f4", whiteSpace: "pre-wrap", fontSize: 14 }}>{c.idea}</Text>;

  switch (template) {
    case "commission-received": {
      const copy = await emailCopy(commissionReceivedEmail, vars);
      return toCustomer(copy.subject, copy.footer, (
        <>
          <H1>{copy.heading}</H1>
          <Paras muted text={copy.body} />
          {idea}
          <PillButton accent={accent} href={page}>
            {copy.button}
          </PillButton>
        </>
      ));
    }
    case "commission-new": {
      // {shade} and {when} are filled from other fields, so they're left for the second pass.
      const copy = await emailCopy(commissionNewEmail, { ...vars, neededBy: c.neededBy, photos: commissionPhotos(c).length });
      const details = fill(copy.details, { shade: c.shade || copy.noShade, when: c.neededBy ? copy.wantedBy : copy.noDate });
      return toOwner(copy.subject, copy.footer, (
        <>
          <H1>{copy.heading}</H1>
          <P>
            {c.name} · {c.email}
            {c.phone ? ` · ${c.phone}` : ""}
          </P>
          {idea}
          <Paras muted text={details} />
          <PillButton accent={accent} href={admin}>
            {copy.button}
          </PillButton>
        </>
      ));
    }
    case "commission-quote": {
      if (c.status !== "QUOTED" || c.quoteCents == null) return null;
      const copy = await emailCopy(commissionQuoteEmail, vars);
      return toCustomer(copy.subject, copy.footer, (
        <>
          <H1>{copy.heading}</H1>
          <Text style={{ margin: "0 0 12px", fontSize: 28, fontWeight: 800, color: accent.brand }}>{money(c.quoteCents)}</Text>
          {c.quoteNote && <P>{c.quoteNote}</P>}
          <Paras muted text={copy.body} />
          <PillButton accent={accent} href={page}>
            {copy.button}
          </PillButton>
        </>
      ));
    }
    case "commission-accepted": {
      const copy = await emailCopy(commissionAcceptedEmail, vars);
      return toOwner(copy.subject, copy.footer, (
        <>
          <H1>{copy.heading}</H1>
          <Paras text={copy.body} />
          {idea}
          <PillButton accent={accent} href={admin}>
            {copy.button}
          </PillButton>
        </>
      ));
    }
    case "commission-declined": {
      const copy = await emailCopy(commissionDeclinedEmail, vars);
      return toOwner(copy.subject, copy.footer, (
        <>
          <H1>{copy.heading}</H1>
          <Paras text={copy.body} />
          {idea}
        </>
      ));
    }
  }
}

async function send(to: string, subject: string, footer: string, body: React.ReactNode, replyTo: string): Promise<OutgoingEmail> {
  const html = await render(
    <EmailLayout brand="lightlab" preview={subject} footerNote={footer}>
      {body}
    </EmailLayout>,
  );
  return { to, replyTo, subject, html, text: toPlainText(html) };
}
