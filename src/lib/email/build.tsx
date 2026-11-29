import "server-only";
import { invoiceFileName, loadInvoice } from "@/lib/invoice/data";
import { renderInvoicePdf } from "@/lib/invoice/pdf";
import { render, toPlainText } from "@react-email/render";
import { legal } from "@config/site";
import { privateSite } from "@config/private.server";
import { CustomerReceipt } from "@/emails/CustomerReceipt";
import { LightLabOrderConfirmed } from "@/emails/lightlab/OrderConfirmed";
import { LightLabStandReceipt } from "@/emails/lightlab/StandReceipt";
import { OwnerNewOrder } from "@/emails/OwnerNewOrder";
import { ReadyForPickup } from "@/emails/ReadyForPickup";
import { Shipped } from "@/emails/Shipped";
import { StatusUpdate } from "@/emails/StatusUpdate";
import { money } from "@/lib/format";
import { statusInfo } from "@/lib/orders/status";
import type { OrderEmailData } from "./data";
import { emailCopy } from "./copy/server";
import { onPrintBedEmail, pickupChangedEmail, printedEmail, readyForPickupEmail, shippedEmail, statusUpdateEmail } from "./copy/defs/orders";
import { customerReceiptEmail, lightlabOrderConfirmedEmail, lightlabStandReceiptEmail, ownerNewOrderEmail } from "./copy/defs/orders-more";
import type { EmailAttachment, OutgoingEmail } from "./transport";

export const EMAIL_TEMPLATES = ["customer-receipt", "owner-new-order", "ready-for-pickup", "shipped", "status-update", "on-print-bed", "printed", "pickup-changed"] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

/** Renders one of the order emails to HTML + plain text, with recipient and subject. */
export async function buildEmail(template: EmailTemplate, d: OrderEmailData, opts: { note?: string | null; signInUrl?: string; hours?: string } = {}): Promise<OutgoingEmail> {
  let to = d.customerEmail;
  let replyTo: string | undefined = privateSite.ownerEmail;
  let subject: string;
  let node: React.ReactElement;
  const first = d.customerName.split(/\s+/)[0];
  const vars = { firstName: first, name: d.customerName, orderNumber: d.orderNumber, total: money(d.totalCents) };

  // A shipped order must never get the pickup-address email, whatever was queued.
  if (template === "ready-for-pickup" && d.fulfillment === "SHIP") template = "shipped";

  switch (template) {
    case "customer-receipt":
      // LightLab has its own designs: one for website orders, one for sales made at the stand or kiosk.
      if (d.lightlab && d.inPerson) {
        const copy = await emailCopy(lightlabStandReceiptEmail, { ...vars, firstNameComma: first ? `, ${first}` : "" });
        subject = copy.subject;
        node = <LightLabStandReceipt d={d} signInUrl={opts.signInUrl} copy={copy} />;
      } else if (d.lightlab) {
        const lamps = d.items.reduce((n, i) => n + i.quantity, 0);
        const copy = await emailCopy(lightlabOrderConfirmedEmail, { ...vars, lamp: lamps === 1 ? "lamp" : "lamps", itThem: lamps === 1 ? "it" : "them", yourLamps: lamps === 1 ? "Your lamp is" : "Your lamps are" });
        subject = copy.subject;
        node = <LightLabOrderConfirmed d={d} signInUrl={opts.signInUrl} copy={copy} />;
      } else {
        const copy = await emailCopy(customerReceiptEmail, vars);
        subject = copy.subject;
        node = <CustomerReceipt d={d} signInUrl={opts.signInUrl} copy={copy} />;
      }
      break;
    case "owner-new-order": {
      to = privateSite.ownerEmail;
      replyTo = d.customerEmail;
      const copy = await emailCopy(ownerNewOrderEmail, { ...vars, pieces: d.items.reduce((n, i) => n + i.quantity, 0), grams: d.totalGrams.toFixed(0), hours: d.totalHoursLabel });
      subject = copy.subject;
      node = <OwnerNewOrder d={d} copy={copy} />;
      break;
    }
    case "ready-for-pickup":
      {
        const copy = await emailCopy(readyForPickupEmail, { ...vars, pickupDays: legal.pickupWindowDays });
        subject = copy.subject;
        node = <ReadyForPickup d={d} copy={copy} />;
      }
      break;
    case "shipped":
      {
        const copy = await emailCopy(shippedEmail, { ...vars, tracking: d.tracking?.number ?? "" });
        subject = copy.subject;
        node = <Shipped d={d} note={opts.note} copy={copy} />;
      }
      break;
    case "status-update":
      {
        const s = statusInfo(d.status, d.fulfillment);
        const copy = await emailCopy(statusUpdateEmail, { ...vars, status: s.label, statusMessage: s.customer });
        subject = copy.subject;
        node = <StatusUpdate d={d} note={opts.note} copy={copy} />;
      }
      break;
    // Sent by the connected printer (src/lib/bambu/notify.ts): same simple layout as a status update.
    case "on-print-bed":
    case "printed":
      {
        const copy = template === "printed" ? await emailCopy(printedEmail, vars) : await emailCopy(onPrintBedEmail, { ...vars, hours: opts.hours ?? "a few hours" });
        subject = copy.subject;
        node = <StatusUpdate d={d} copy={copy} />;
      }
      break;
    case "pickup-changed":
      {
        const copy = await emailCopy(pickupChangedEmail, { ...vars, pickup: d.pickupWhen ?? "a time we'll arrange with you" });
        subject = copy.subject;
        node = <StatusUpdate d={d} note={opts.note} copy={copy} />;
      }
      break;
  }

  const html = await render(node);
  // The order confirmation carries the invoice as a PDF.
  const attachments = template === "customer-receipt" ? await invoiceAttachment(d.orderId) : undefined;
  return { to, replyTo, subject, html, text: toPlainText(html), attachments };
}

async function invoiceAttachment(orderId: string): Promise<EmailAttachment[] | undefined> {
  const invoice = await loadInvoice({ id: orderId });
  if (!invoice) return undefined;
  return [{ filename: invoiceFileName(invoice.orderNumber, invoice.brand), content: await renderInvoicePdf(invoice), contentType: "application/pdf" }];
}
