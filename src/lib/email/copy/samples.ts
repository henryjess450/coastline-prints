import "server-only";
import { appUrl, type OrderEmailData } from "@/lib/email/data";
import type { GiftData } from "@/lib/giftcards/server";

/*
 * Made-up records for the Admin > Emails preview. Never real customers, so the
 * preview is safe to look at anywhere and works before the first order.
 */

export function sampleOrder(opts: { lightlab?: boolean; ship?: boolean; booked?: boolean; tracked?: boolean; status?: string; inPerson?: boolean } = {}): OrderEmailData {
  const base = appUrl();
  const ll = !!opts.lightlab;
  const ship = !!opts.ship;
  const items = ll
    ? [{ fileName: "Fun-gi lamp", quantity: 1, material: "LightLab", colorName: "Red cap", quality: "", infill: "", size: "", printerName: "", grams: 0, hoursLabel: "", lineCents: 4500, product: true, image: null }]
    : [
        { fileName: "dragon-planter.stl", quantity: 1, material: "PLA", colorName: "Ocean Blue", quality: "Standard (0.2 mm)", infill: "15%", size: "120 × 96 × 88 mm", printerName: "A1 Mini", grams: 84, hoursLabel: "3 h 40 min", lineCents: 1240, product: false, image: null },
        { fileName: "cable-clip.stl", quantity: 4, material: "PETG", colorName: "Sunset Orange", quality: "Draft (0.28 mm)", infill: "20%", size: "30 × 12 × 10 mm", printerName: "A1 Mini", grams: 12, hoursLabel: "40 min", lineCents: 380, product: false, image: null },
      ];
  const subtotal = items.reduce((s, i) => s + i.lineCents, 0);
  const shipping = ship ? 1650 : 0;
  return {
    lightlab: ll,
    products: ll,
    inPerson: !!opts.inPerson,
    source: opts.inPerson ? "LightLab market stall" : null,
    nextMarket: ll ? { name: "Holiday Craft Fair", when: "Saturday, December 5 · 10 am to 4 pm" } : null,
    orderId: "sample",
    orderNumber: ll ? "LL-2611-SAMP" : "CP-2611-SAMP",
    status: opts.status ?? "PAID",
    createdAt: new Date().toISOString(),
    customerName: "Sam Rivera",
    customerEmail: "sam@example.com",
    customerPhone: "250 555 0123",
    notes: ll ? null : "Could the dragon be glossy if possible?",
    items,
    baseFeeCents: ll ? 0 : 750,
    minimumAdjCents: 0,
    discounts: [],
    returning: null,
    totalCents: subtotal + (ll ? 0 : 750) + shipping,
    totalGrams: items.reduce((s, i) => s + i.grams * i.quantity, 0),
    totalHoursLabel: "4 h 20 min",
    card: "Visa ending 4242",
    fulfillment: ship ? "SHIP" : "PICKUP",
    pickupAddress: ship ? null : "123 Example St, Victoria, BC",
    atMarket: false,
    shippingCents: shipping,
    shipTo: ship ? ["Sam Rivera", "456 Sample Rd", "Victoria BC  V8V 1A1"] : null,
    shippingLabel: ship ? "Canada Post · Expedited" : null,
    tracking: ship && opts.tracked !== false ? { number: "1234567890123456", url: "https://www.canadapost-postescanada.ca/track-reperage/en#/details/1234567890123456" } : null,
    tracked: opts.tracked !== false,
    pickupWhen: ship || opts.booked === false ? null : "Friday, December 4, 4 to 5 pm",
    links: { confirmation: `${base}/orders/sample`, status: `${base}/status`, admin: `${base}/admin`, invoice: `${base}/orders/sample/invoice`, receipt: null },
  };
}

/** A made-up gift card purchase (not a real card). */
export function sampleGift(opts: { now?: boolean; bonus?: boolean } = {}): GiftData {
  return {
    id: "sample",
    amountCents: opts.bonus ? 5500 : 5000,
    amount: opts.bonus ? "$55.00" : "$50.00",
    paid: "$50.00",
    bonus: opts.bonus ? "$5.00" : null,
    design: "coastline",
    revealUrl: `${appUrl()}/gift/sample`,
    buyerName: "Sam Rivera",
    buyerEmail: "sam@example.com",
    recipientName: "Jordan Lee",
    recipientEmail: "jordan@example.com",
    message: "Happy birthday! Print something awesome.",
    sendOn: opts.now ? null : "2026-12-12",
    deliverAt: new Date("2026-12-12T17:00:00Z"),
    number: "1234 5678 1234 5678",
    pin: "CP12345",
    receiptUrl: null,
    card: "VISA •••• 4242",
  };
}
