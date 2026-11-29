import "server-only";
import { appUrl } from "@/lib/email/data";
import type { CommissionEmailData } from "@/lib/commissions/emails";
import type { HoldEmailData } from "@/lib/shop/hold-emails";
import type { RestockData, StockAlertData } from "@/lib/shop/emails";

/* Made-up LightLab records for the Admin > Emails preview (never real customers). */

export function sampleStockAlert(soldOut: boolean): StockAlertData {
  return { label: "Fun-gi (Red cap)", left: soldOut ? 0 : 2, waiting: soldOut ? 3 : 0, lightlab: true, adminUrl: `${appUrl()}/lightlab/admin` };
}

export function sampleRestock(kind: "back" | "drop" | "limited"): RestockData {
  return {
    email: "sam@example.com",
    label: "Fun-gi (Red cap)",
    name: "Fun-gi",
    price: "$45.00",
    image: null,
    url: `${appUrl()}/lightlab`,
    dropped: kind !== "back",
    editionSize: kind === "limited" ? 25 : null,
  };
}

export function sampleHold(): HoldEmailData {
  return {
    name: "Sam Rivera",
    email: "sam@example.com",
    phone: "250 555 0123",
    label: "Fun-gi",
    quantity: 2,
    token: "sample",
    slotStart: "11:00",
    slotEnd: "11:30",
    market: { id: "sample", name: "Holiday Craft Fair", date: "2026-12-05", place: "Market Square", address: "560 Johnson St, Victoria, BC" },
  };
}

export function sampleCommission(opts: { date?: boolean } = {}): CommissionEmailData {
  return {
    id: "sample",
    token: "sample",
    status: "QUOTED",
    name: "Sam Rivera",
    email: "sam@example.com",
    phone: "250 555 0123",
    idea: "A little lighthouse lamp for my dad's desk, with a warm glow at the top.",
    shade: "",
    neededBy: opts.date === false ? "" : "December 20",
    photos: "[]",
    quoteCents: 6500,
    quoteNote: "Includes a 3 m cable and a warm white bulb.",
  };
}
