import "server-only";
import { render, toPlainText } from "@react-email/render";
import { privateSite } from "@config/private.server";
import { tagged } from "@/lib/attribution";
import { GiftCardBuyer, GiftCardOwner, GiftCardRecipient } from "@/emails/GiftCard";
import type { OutgoingEmail } from "@/lib/email/transport";
import { emailCopy } from "@/lib/email/copy/server";
import { giftBuyerEmail, giftOwnerEmail, giftRecipientEmail } from "@/lib/email/copy/defs/customers";
import { renderGiftCardPng } from "./card-image";
import { GIFT_WORKS_ON } from "./designs";
import { friendlyDate } from "./rules";
import type { GiftData, GiftEmailTemplate } from "./server";

/** Renders one of the gift card emails, with the card picture attached inline. */
export async function buildGiftEmail(template: GiftEmailTemplate, g: GiftData): Promise<OutgoingEmail> {
  const when = g.sendOn ? friendlyDate(g.sendOn) : null;
  const base = (process.env.APP_URL ?? "https://coastlineprints.ca").replace(/\/$/, "");
  const orderUrl = tagged(`${base}/order`, "gift-card");
  let to: string;
  let subject: string;
  let replyTo: string | undefined = privateSite.ownerEmail;
  let node: React.ReactElement;
  let withCard = true;
  const redeemUrl = `${base}/redeem`;
  const vars = {
    buyerName: g.buyerName,
    buyerFirst: g.buyerName.split(/\s+/)[0],
    buyerEmail: g.buyerEmail,
    recipientName: g.recipientName,
    recipientFirst: g.recipientName.split(/\s+/)[0],
    recipientEmail: g.recipientEmail,
    amount: g.amount,
    paid: g.paid,
    bonus: g.bonus,
    when,
  };

  switch (template) {
    case "gift-recipient":
      to = g.recipientEmail;
      {
        const copy = await emailCopy(giftRecipientEmail, { ...vars, worksOn: GIFT_WORKS_ON, redeemLink: redeemUrl.replace(/^https?:\/\//, "") });
        subject = g.design === "holiday" ? copy.subjectHoliday : copy.subject;
        node = <GiftCardRecipient g={g} orderUrl={orderUrl} redeemUrl={redeemUrl} copy={copy} />;
      }
      break;
    case "gift-buyer":
      to = g.buyerEmail;
      {
        const copy = await emailCopy(giftBuyerEmail, { ...vars, card: g.card });
        subject = when ? copy.subject : copy.subjectNow;
        node = <GiftCardBuyer g={g} when={when} copy={copy} />;
      }
      break;
    case "gift-owner":
      to = privateSite.ownerEmail;
      replyTo = g.buyerEmail;
      {
        const copy = await emailCopy(giftOwnerEmail, { ...vars, number: g.number });
        subject = copy.subject;
        node = <GiftCardOwner g={g} when={when} copy={copy} />;
      }
      withCard = false;
      break;
  }

  const html = await render(node);
  // The holiday recipient email has no picture (it's revealed on the site).
  if (template === "gift-recipient" && g.design === "holiday") withCard = false;
  const attachments = withCard ? [{ filename: "coastline-prints-gift-card.png", content: await renderGiftCardPng(g), contentType: "image/png", cid: "giftcard" }] : undefined;
  return { to, replyTo, subject, html, text: toPlainText(html), attachments };
}
