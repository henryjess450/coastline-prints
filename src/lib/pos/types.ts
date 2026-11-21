import { z } from "zod";
import { cartItemSchema } from "@/lib/pricing/cart-schema";
import { shopLineSchema } from "@/lib/shop/schema";
import { CUSTOM_TEXT_MAX, type ShopOptionSet } from "@/lib/shop/types";
import { addDays, todayIn } from "@/lib/pickup";
import { pickup } from "@config/pickup";
import { uploads } from "@config/site";
import { prizes } from "@config/rewards";

/**
 * The in-person register (POS). The cashier rings up shop products, one-off
 * custom amounts and uploaded prints; the customer watches the cart on a
 * tablet (a paired display, or the same iPad turned around) and can type an
 * email for their receipt. Payment is taken outside the site (cash,
 * e-Transfer, or the owner's own card reader) and recorded here.
 */

export const POS_BRANDS = [
  { id: "lightlab", name: "LightLab", source: "LightLab market stall" },
  { id: "coastline", name: "Coastline Prints", source: "In person" },
] as const;
export type PosBrand = (typeof POS_BRANDS)[number]["id"];

export const POS_PAYMENTS = [
  { id: "CASH", label: "Cash" },
  { id: "CARD", label: "Card" },
  { id: "ETRANSFER", label: "e-Transfer" },
  { id: "OTHER", label: "Other" },
] as const;
export type PosPayment = (typeof POS_PAYMENTS)[number]["id"];

/** A one-off line rung up by hand, like "Custom keychain $12". */
export const customLineSchema = z.object({
  name: z.string().trim().min(1, "Give the custom item a name.").max(80),
  unitCents: z.number().int().min(0).max(1_000_000),
  quantity: z.number().int().min(1).max(99),
});
export type CustomLine = z.infer<typeof customLineSchema>;

/** What's in the cart. Prints are Coastline only; products come from the brand's own shop. */
export const posCartSchema = z
  .object({
    brand: z.enum(["lightlab", "coastline"]),
    items: z.array(cartItemSchema).max(uploads.maxFilesPerOrder).default([]),
    products: z.array(shopLineSchema).max(40).default([]),
    custom: z.array(customLineSchema).max(40).default([]),
    /** Coupon and gift card codes; gift cards as "number:PIN". */
    codes: z.array(z.string().trim().min(1).max(60)).max(4).default([]),
    /** Only used to check invite codes against the customer. */
    email: z.union([z.literal(""), z.string().trim().toLowerCase().email()]).default(""),
    /** Paying through a Square link: add the card processing fee (when it's switched on in admin). */
    cardFee: z.boolean().default(false),
  })
  .refine((c) => c.brand === "coastline" || c.items.length === 0, { message: "Prints are sold as Coastline Prints.", path: ["items"] });

export const posSaleSchema = z.object({
  /** One id per sale, so a double tap can't ring it up twice. */
  attemptId: z.string().uuid(),
  cart: posCartSchema,
  /** The total the cashier saw. If it changed (stock, a gift card used elsewhere), stop and show the new one. */
  expectedTotalCents: z.number().int().min(0),
  payment: z.enum(["CASH", "CARD", "ETRANSFER", "OTHER"]),
  /** Paid through a Square payment link: its payment, checked with Square before the order is made. */
  squarePaymentId: z.string().max(80).nullable().default(null),
  /** Cash handed over, to work out change. */
  tenderedCents: z.number().int().min(0).max(10_000_000).nullable().default(null),
  source: z.string().trim().min(2).max(60),
  customer: z.object({
    name: z.string().trim().max(100).default(""),
    email: z.union([z.literal(""), z.string().trim().toLowerCase().email("That email doesn't look right.").max(200)]).default(""),
    phone: z.string().trim().max(30).default(""),
    notes: z.string().trim().max(1000).default(""),
  }),
  /** They walk away with it (marks the order picked up). Off for prints that still need printing. */
  handedOver: z.boolean().default(true),
  printTicket: z.boolean().default(false),
  /** LightLab stand slips for the customer (receipt, gift receipt, order ticket), themed for the market. */
  slips: z.array(z.enum(["receipt", "gift", "claim"])).max(3).default([]),
  /** The market the stand is at today (Admin > Receipts), for the slips' theme. */
  marketId: z.string().max(40).nullable().default(null),
  emailCustomer: z.boolean().default(true),
  /**
   * Rung up while the iPad was offline and sent once it was back: when it
   * happened and the total the customer paid. It's recorded even if stock or
   * prices changed since (the lamp is already gone).
   */
  offline: z.object({ at: z.string().datetime(), totalCents: z.number().int().min(0) }).nullable().default(null),
  /** The paired display, to show the thank-you screen. */
  registerId: z.string().max(40).nullable().default(null),
  /** Taken with Start order: made later and picked up on this day. Makes their account and emails them and the owner. */
  order: z.object({ needBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable().default(null),
  /** From the self-checkout kiosk: its orders are paid by Square link and made to order (stock isn't checked). */
  kiosk: z.boolean().default(false),
});

export type PosCartInput = z.input<typeof posCartSchema>;
export type PosSaleInput = z.input<typeof posSaleSchema>;

/** One line as the register and the customer see it. */
export type PosLineView = {
  key: string;
  name: string;
  detail?: string;
  quantity: number;
  cents: number | null;
  error?: string;
  kind: "product" | "print" | "custom";
  /** Product photo. */
  image?: string;
  /** Prints: the filament colour. */
  swatch?: string;
};

/** The server's price for a cart. */
export type PosQuote = {
  ok: boolean;
  error?: string;
  lines: PosLineView[];
  /** Order fee and minimum top-up (prints only). */
  fees: { label: string; cents: number }[];
  discounts: { label: string; cents: number }[];
  /** Codes that couldn't be used, and why. */
  rejected: { code: string; reason: string }[];
  totalCents: number;
  /** Priced by the register itself while offline. */
  offline?: boolean;
};

/**
 * Something the cashier puts in front of the customer, over whatever the
 * display is showing. Each has an id so the customer's answer can be matched.
 */
export type PosPopup =
  /** Their email, for the receipt. */
  | { id: string; kind: "email" }
  /** Join Coastline Rewards: makes an account and emails them how to sign in. */
  | { id: string; kind: "account" }
  /** "Shopped with us before?": they type their phone number on a number pad to bring up their account. */
  | { id: string; kind: "lookup" }
  /** Found with points to spend: which reward to use on today's order (one), or save them. */
  | { id: string; kind: "redeem"; name: string | null; points: number; totalCents: number; prizes: RedeemChoice[] }
  /** Join LightLab updates: name and email for news (no account email). `source` is the market. */
  | { id: string; kind: "join"; source?: string }
  /** A Square payment link to scan and pay on their phone. */
  | { id: string; kind: "card-link"; url: string; amountCents: number; paid?: boolean }
  /** Before Scan to pay, when the card fee is on: "Would you like to cover our payment processing fees?" */
  | { id: string; kind: "fee-ask"; feeCents: number; why: string }
  /** Where to send an e-Transfer. */
  | { id: string; kind: "etransfer"; sendTo: string; amountCents: number; message: string }
  /** A link to scan: Instagram, a Google review... */
  | { id: string; kind: "qr"; title: string; text?: string; url: string }
  /** A note typed by the cashier. */
  | { id: string; kind: "message"; title: string; text?: string }
  /** Start order: "Order for {firstName}", where they fill in their details, colours and the day they need it. */
  | { id: string; kind: "order"; firstName: string; items: PosOrderItem[]; minDate: string };

/** The customer's answer to a popup, picked up by the register. */
export type PosReply = { popupId: string; kind: "email" | "account" | "join" | "order" | "dismiss" | "fee-yes" | "fee-no" | "lookup" | "redeem"; email?: string; name?: string; created?: boolean; order?: PosOrderDetails; /** "lookup": the account found by their phone number. */ phone?: string; points?: number; /** "redeem": the reward they picked. */ prizeId?: string; at: number };

/** A reward on the redeem popup: dollars off today's order for points. */
export type RedeemChoice = { id: string; title: string; points: number; valueCents: number };

/** Rewards that can be used at the register: dollars off (the order-fee and gift card prizes are online only). */
export const registerPrizes = (): RedeemChoice[] => prizes.filter((p) => p.kind === "coupon").map((p) => ({ id: p.id, title: p.title, points: p.points, valueCents: p.valueCents ?? 0 }));

/** Digits in a phone number typed on the display's number pad (10 for North America; a few more for elsewhere). */
export const LOOKUP_DIGITS = { min: 10, max: 11 };

/**
 * Start order: things made later and picked up (or shipped) on a day at
 * least a week away. The cashier picks the products and types a first name;
 * the customer fills in the rest on the display.
 */
export const ORDER_LEAD_DAYS = 7;

/** The first day they can ask for ("YYYY-MM-DD", shop time zone). */
export const orderMinDate = (now = new Date()) => addDays(todayIn(pickup.timeZone, now), ORDER_LEAD_DAYS);

/** A product on the order form: they choose its colour (its options) and any personalisation. */
export type PosOrderItem = {
  key: string;
  productId: string;
  name: string;
  image?: string;
  quantity: number;
  colours: { id: string; name: string; hex: string | null }[];
  /** More to choose (cord colour, plug...): one choice from each. */
  optionSets?: ShopOptionSet[];
  /** The product's personalisation prompt, e.g. "Name on the lamp". */
  personalize: string | null;
};

/** What the customer fills in on the order form. */
export const posOrderDetailsSchema = z.object({
  phone: z.string().trim().min(7, "Add your phone number.").max(30).regex(/^[\d\s()+.-]+$/, "That phone number doesn't look right."),
  email: z.string().trim().toLowerCase().email("That email doesn't look right.").max(200),
  needBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the day you need it by."),
  /** Anything else they want changed. */
  notes: z.string().trim().max(1000).default(""),
  lines: z
    .array(z.object({ key: z.string().min(1).max(40), variantId: z.string().max(40).nullable().default(null), customText: z.string().trim().max(CUSTOM_TEXT_MAX).default(""), choices: z.array(z.string().min(1).max(40)).max(12).optional() }))
    .min(1)
    .max(40),
});
export type PosOrderDetails = z.infer<typeof posOrderDetailsSchema>;

/** Checks the answers against the form that was shown. Null when it's all there. */
export function orderDetailsError(popup: Extract<PosPopup, { kind: "order" }>, d: PosOrderDetails) {
  if (d.needBy < popup.minDate) return "Pick a day at least a week away.";
  for (const item of popup.items) {
    const line = d.lines.find((l) => l.key === item.key);
    if (!line) return `Choose the options for ${item.name}.`;
    if (item.colours.length && !item.colours.some((c) => c.id === line.variantId)) return `Choose a colour for ${item.name}.`;
    if (item.personalize && !line.customText) return `Fill in "${item.personalize}" for ${item.name}.`;
  }
  return null;
}

/** What the customer display shows. Pushed by the cashier, a few times a second at most. */
export type PosScreen = {
  stage: "idle" | "cart" | "done";
  brand?: PosBrand;
  lines?: PosLineView[];
  fees?: { label: string; cents: number }[];
  discounts?: { label: string; cents: number }[];
  totalCents?: number;
  /** How they're paying, and cash given (for the change). */
  payment?: PosPayment | "LINK" | null;
  tenderedCents?: number | null;
  /** The email their receipt goes to. */
  email?: string;
  /** Start order: whose order it is, and the day it's ready ("YYYY-MM-DD"). */
  orderFor?: string;
  needBy?: string;
  /** Done stage. */
  orderNumber?: string;
  emailed?: boolean;
  popup?: PosPopup | null;
  /** A customer with an account the cashier found (or who just joined): greeted by first name, with their points. */
  greeting?: PosGreeting;
};

export type PosGreeting = { name: string | null; points: number; /** Joined at the register just now. */ isNew?: boolean };

/** "4KX7Q2": no 0/O or 1/I, easy to read across a table. */
export const PAIR_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const PAIR_LENGTH = 6;
export const normalizePairCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, PAIR_LENGTH);

/**
 * The LightLab customer display's slideshow between sales. The owner picks
 * which slides run and in what order (Admin > Display), and which lamps get
 * a slide of their own (none until picked).
 */
export const SLIDE_KINDS = [
  { id: "welcome", name: "Welcome", hint: "Hi there! with the lamp drawings" },
  { id: "lamps", name: "Your picked lamps", hint: "One slide per lamp you pick below" },
  { id: "markets", name: "Find us next", hint: "Upcoming market dates, hours and places" },
  { id: "shop", name: "Order online", hint: "QR to the shop, ships across Canada" },
  { id: "gifts", name: "Gift cards", hint: "QR to gift cards" },
  { id: "orders", name: "We take orders", hint: "Order at the stand, ready in about a week" },
  { id: "made", name: "Made in Victoria", hint: "Designed and 3D printed here" },
  { id: "comeback", name: "Come back coupon", hint: "Keep your receipt for % off next time" },
  { id: "coastline", name: "Coastline Prints", hint: "Custom 3D printing, with a QR" },
  { id: "follow", name: "Follow along", hint: "Instagram QR" },
  { id: "review", name: "Leave a review", hint: "Google reviews QR" },
] as const;
export type SlideKind = (typeof SLIDE_KINDS)[number]["id"];

export const displaySettingsSchema = z.object({
  /** In order; the ones listed run. */
  // Slides that no longer exist (like "pickup", gone 2026-11-11) drop out instead of resetting the whole list.
  slides: z.preprocess(
    (v) => (Array.isArray(v) ? v.filter((x) => SLIDE_KINDS.some((k) => k.id === x)) : v),
    z.array(z.enum(SLIDE_KINDS.map((k) => k.id) as [SlideKind, ...SlideKind[]])).default(["welcome", "markets", "shop", "orders", "gifts", "made", "comeback", "coastline", "follow"]),
  ),
  /** Lamps with a slide of their own (product ids). */
  products: z.array(z.string().max(40)).max(30).default([]),
  seconds: z.number().int().min(4).max(30).default(8),
});
export type DisplaySettings = z.infer<typeof displaySettingsSchema>;

/** Everything the slideshow shows, loaded by the display. */
export type DisplaySlides = {
  slides: SlideKind[];
  seconds: number;
  products: { name: string; tagline: string; price: string; image: string | null }[];
  markets: { name: string; month: string; day: number; weekday: string; long: string; hours: string; place: string; address: string; note: string }[];
  links: { shop: string; gifts: string; coastline: string; instagram: string; review: string | null };
  /** The come back coupon's percent, when it's on. */
  comebackPercent: number | null;
  /** From the site: the gift card bonus while it's running ("$5 extra on gift cards of $50 or more, until December 24"). */
  giftBonus: string | null;
  /** From the site: "Coastline Prints is the Preferred 3D Printing Partner of LightLab | Victoria". */
  partnerLine: string;
  /** Today's deals at the stand: shown first between sales. */
  deals: { name: string; was: string; now: string; image: string | null }[];
  /** Today's markets and when they end: "We pack up at 3" in the last hour. */
  closing: { date: string; endTime: string }[];
};
