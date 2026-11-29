import "server-only";
import { buildGiftEmail } from "@/lib/giftcards/emails";
import { renderRewardEmail } from "@/lib/codes/reward-email";
import { buildLoginEmail } from "@/lib/account/login-email";
import { renderBroadcastEmail, renderInviteEmail } from "@/lib/broadcast";
import { renderReviewEmail } from "@/lib/reviews";
import { renderEtransferEmail } from "@/lib/payments/etransfer.server";
import { appUrl } from "@/lib/email/data";
import type { EmailPreviews } from "./types";
import { sampleGift } from "../samples";
import { sampleBroadcast, sampleCoupon, sampleEtransfer } from "../samples-customers";

const giftFor = (v: string | undefined) => sampleGift({ now: v === "now", bonus: v === "bonus" });

export const customerPreviews: EmailPreviews = {
  "gift-recipient": (v) => buildGiftEmail("gift-recipient", { ...sampleGift(), design: v === "holiday" ? "holiday" : "coastline" }),
  "gift-buyer": (v) => buildGiftEmail("gift-buyer", giftFor(v)),
  "gift-owner": (v) => buildGiftEmail("gift-owner", giftFor(v)),
  "first-order-coupon": (v) => renderRewardEmail("Sam Rivera", "sam@example.com", { ...sampleCoupon(), saved: v === "saved" }),
  "login-code": (v) => buildLoginEmail("sam@example.com", "482913", { change: v === "change" }),
  "account-invite": () => renderInviteEmail("sam@example.com", "Sam Rivera", "A note you typed when setting up the account shows here."),
  broadcast: () => renderBroadcastEmail(sampleBroadcast(), "sam@example.com", `${appUrl()}/unsubscribe?c=sample&t=sample`),
  "review-request": (v) => renderReviewEmail({ to: "sam@example.com", customerName: "Sam Rivera", orderNumber: "CP-2611-SAMP", shipped: v === "ship" }, "https://g.page/r/example/review"),
  "etransfer-instructions": () => renderEtransferEmail("sam@example.com", sampleEtransfer()),
};
