import "server-only";
import { renderCommissionEmail, type CommissionEmail } from "@/lib/commissions/emails";
import { renderRestockEmail, renderStockAlertEmail } from "@/lib/shop/emails";
import { renderHoldEmail } from "@/lib/shop/hold-emails";
import type { EmailPreviews } from "./types";
import { sampleCommission, sampleHold, sampleRestock, sampleStockAlert } from "../samples-lightlab";

async function commission(template: CommissionEmail, date = true) {
  const email = await renderCommissionEmail(template, sampleCommission({ date }));
  if (!email) throw new Error(`No preview for ${template}`);
  return email;
}

export const lightlabPreviews: EmailPreviews = {
  "lightlab-stock-alert": (v) => renderStockAlertEmail(sampleStockAlert(v === "soldout")),
  "lightlab-back-in-stock": (v) => renderRestockEmail(sampleRestock(v === "drop" ? "drop" : v === "limited" ? "limited" : "back")),
  "stand-hold-customer": () => renderHoldEmail("stand-hold-customer", sampleHold()),
  "stand-hold-owner": () => renderHoldEmail("stand-hold-owner", sampleHold()),
  "commission-received": () => commission("commission-received"),
  "commission-new": (v) => commission("commission-new", v !== "nodate"),
  "commission-quote": () => commission("commission-quote"),
  "commission-accepted": () => commission("commission-accepted"),
  "commission-declined": () => commission("commission-declined"),
};
