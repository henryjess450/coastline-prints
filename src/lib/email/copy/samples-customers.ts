import "server-only";
import { appUrl } from "@/lib/email/data";
import type { EtransferEmailData } from "@/emails/EtransferInstructions";
import type { BroadcastInput } from "@/lib/broadcast";

/* More made-up data for the Admin > Emails preview (see samples.ts). */

export const sampleEtransfer = (): EtransferEmailData => ({
  customerName: "Sam Rivera",
  amountCents: 2450,
  code: "PAY-AB12C",
  sendTo: "payments@example.com",
  deadline: "3:45 pm",
  waitUrl: `${appUrl()}/pay/sample`,
});

export const sampleBroadcast = (): BroadcastInput => ({
  subject: "Holiday printing is open",
  heading: "Holiday printing is open",
  body: "This is where the news you type on Admin > Promote goes.\n\nEach broadcast has its own subject, heading and body.",
  linkUrl: `${appUrl()}/gift-cards`,
  linkLabel: null,
  code: "123456789012",
});

export const sampleCoupon = () => ({ amountCents: 500, code: "123456789012", expiresAt: new Date("2027-03-01T12:00:00Z") });
