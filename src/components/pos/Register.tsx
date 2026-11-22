"use client";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Field, fieldInput as input, PrintFiles, toCartItems, type FileLine, type PrintOptions } from "@/components/admin/PrintFiles";
import { Button } from "@/components/ui/Button";
import { Segmented } from "@/components/ui/Segmented";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";
import { formatPickup } from "@/lib/pickup";
import { orderMinDate, POS_BRANDS, registerPrizes, type CustomLine, type PosBrand, type PosCartInput, type PosLineView, type PosOrderItem, type PosPayment, type PosGreeting, type PosPopup, type PosQuote, type PosReply, type PosSaleInput, type PosScreen } from "@/lib/pos/types";
import { pickup } from "@config/pickup";
import { cardFeeFor, cardFeeWhy, type CardFeeSettings } from "@/lib/pos/card-fee";
import { choiceIds, dealPrice, needsVariant, optionLabel, photosFor, unitPrice, type ShopProductDto } from "@/lib/shop/types";
import { markStaff, staffOn } from "@/lib/pos/staff";
import { PriceCheck } from "./PriceCheck";
import { NO_STAFF, StaffMode, type StaffDraft } from "./StaffMode";
import { ChoiceSets } from "@/components/shop/ChoiceSets";
import { AnimatedMoney, DrawnCheck, Modal, Qr, Thumb, useForceDark } from "./bits";
import { CustomerScreen, type ReplyFn } from "./CustomerScreen";
import { RegisterRewards, type RegisterRedeemed, type RewardsProfile } from "./RegisterRewards";
import { StandDeck, type DeckActions } from "./StandDeck";
import { RegisterLock, type LockState } from "./RegisterLock";
import { forgetLock, lockedOn, lockNow, lockPinSet, setPinAndLock, unlock } from "@/lib/pos/lock";
import { printStandSlipAction } from "@/app/admin/receipt-actions";
import { centsTyped, type DeckPanelName, type DeckState, type RecentSale } from "@/lib/pos/deck";

type ProductLine = { key: string; productId: string; variantId: string | null; quantity: number; customText: string; /** Picked choice ids of the product's option sets (cord colour...). */ choices: string[] };
type PayKind = PosPayment | "LINK";

/** "Sam" from "Sam Lee"; null when there's no name to greet. */
const firstName = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || null;
type Done = { orderId: string; orderNumber: string; changeCents: number | null; emailed: boolean; screen: PosScreen; /** Saved on this iPad to send when back online. */ offline?: boolean };

/** A sale rung up with no internet, kept on this iPad until the site takes it. */
type QueuedSale = { body: PosSaleInput; label: string; totalCents: number; at: string; /** Why the site refused it (it's kept so nothing is lost). */ error?: string };

/** Offline sales as saved on this iPad right now. */
function readQueue(): QueuedSale[] {
  try {
    return JSON.parse(store.get("offline-queue") ?? "[]") as QueuedSale[];
  } catch {
    return [];
  }
}

/** A sale or quote request with no answer in this long counts as offline. */
const OFFLINE_AFTER_MS = 8000;
const isNetworkError = (e: unknown) => e instanceof TypeError || (e as Error)?.name === "AbortError" || (e as Error)?.name === "TimeoutError";
type PayLink = { linkId: string; url: string; orderId: string; amountCents: number };
type Panel = null | "custom" | "print" | "codes" | "customer" | "send" | "order" | "price" | "staff" | { product: ShopProductDto };
/** Start order: who it's for, what they're ordering (until they fill in the form), and the day they need it. */
type TakenOrder = { firstName: string; items: PosOrderItem[]; popupId: string; needBy: string | null };
/** Markets the LightLab stand sells at: today's market days, then the receipt designs. `id` is the market's name. */
export type RegisterMarket = { id: string; name: string };
type Slip = "receipt" | "gift" | "claim";

export type RegisterLinks = { etransferEmail: string | null; instagram: string; review: string | null; payLinks: boolean; /** The card processing fee settings when it's switched on (the customer is asked whether to cover it). */ cardFee: CardFeeSettings | null };

const store = {
  get: (k: string) => {
    try {
      return localStorage.getItem(`pos:${k}`);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v == null) localStorage.removeItem(`pos:${k}`);
      else localStorage.setItem(`pos:${k}`, v);
    } catch {}
  },
};

const dollars = (v: string) => (v.trim() === "" ? null : Math.round(Number(v.replace(/[$,\s]/g, "")) * 100));
const popupId = () => crypto.randomUUID().slice(0, 12);

const PAY_TILES: { id: PayKind; label: string; hint: string; icon: string }[] = [
  { id: "CASH", label: "Cash", hint: "Work out change", icon: "💵" },
  { id: "CARD", label: "Card reader", hint: "Your own reader", icon: "💳" },
  { id: "LINK", label: "Scan to pay", hint: "Square QR on the display", icon: "📱" },
  { id: "ETRANSFER", label: "e-Transfer", hint: "Shows where to send", icon: "🏦" },
  { id: "OTHER", label: "Other", hint: "Anything else", icon: "✳︎" },
];

/**
 * The cashier side of the register, dark and tile based. Tap products to
 * ring them up; custom items, prints, codes, customer details and payment
 * each open as a popup. The customer follows along on a paired display (or
 * this iPad turned around), where the cashier can also put popups: a receipt
 * email box, joining rewards, a Square QR to pay, e-Transfer details, links
 * to scan and notes.
 */
export function Register({ products, printOptions, links, markets }: { products: Record<PosBrand, ShopProductDto[]>; printOptions: PrintOptions; links: RegisterLinks; markets: RegisterMarket[] }) {
  useForceDark();
  const router = useRouter();
  const [brand, setBrandState] = useState<PosBrand>("lightlab");
  const [source, setSource] = useState<string>(POS_BRANDS[0].source);
  const [registerId, setRegisterId] = useState<string | null>(null);
  const [marketId, setMarketId] = useState<string | null>(null);
  /** When a sale starts, the paired display asks "Shopped with us before?" with a number pad for their phone number. Kept on this device. */
  const [askJoin, setAskJoin] = useState(true);
  const askedJoin = useRef(false);
  /** Slips the cashier last chose for a sale; kept on this device. */
  const [saleSlips, setSaleSlips] = useState<Slip[]>([]);
  const [online, setOnline] = useState(true);
  const [flip, setFlip] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [pay, setPay] = useState<PayKind | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  /** Staff mode: locked to the register for a helper (settings and the admin menu hidden). Kept on this iPad. */
  const [staff, setStaff] = useState(false);

  const [lines, setLines] = useState<ProductLine[]>([]);
  const [custom, setCustom] = useState<(CustomLine & { key: string })[]>([]);
  const [files, setFiles] = useState<FileLine[]>([]);
  const [codes, setCodes] = useState<string[]>([]);
  const [customer, setCustomer] = useState({ name: "", email: "", phone: "", notes: "" });
  /** A customer with an account (found with the lookup, or just joined): the display greets them. Only while their email is the sale's. */
  const [member, setMember] = useState<(PosGreeting & { email: string }) | null>(null);
  // Rewards points spent on this sale (a one-use coupon in `codes`); undone if the sale is cleared unpaid.
  const [redeemed, setRedeemed] = useState<RegisterRedeemed | null>(null);
  const [popup, setPopup] = useState<PosPopup | null>(null);
  const [tendered, setTendered] = useState("");
  const [opts, setOpts] = useState({ handedOver: true, printTicket: false, emailCustomer: true });
  const [quote, setQuote] = useState<PosQuote | null>(null);
  /** Which cart the quote is for, so a payment link is only made from an up-to-date total. */
  const [quotedFor, setQuotedFor] = useState("");
  /** Scan to pay with the card fee on: the customer's answer to covering it (null = not asked yet). */
  const [coverFee, setCoverFee] = useState<boolean | null>(null);
  /** Scan to pay asks "Would you like to cover our payment processing fees?" (when the fee is on in admin). Switch off on this device to never ask. */
  const [askFee, setAskFee] = useState(true);
  const feeSettings = askFee ? links.cardFee : null;
  /** No internet: the register prices lamps and custom items itself and keeps sales here until it's back. */
  const [offline, setOffline] = useState(false);
  const [queue, setQueueState] = useState<QueuedSale[]>([]);
  const setQueue = useCallback((next: QueuedSale[]) => {
    setQueueState(next);
    store.set("offline-queue", next.length ? JSON.stringify(next) : null);
  }, []);
  const [attemptId, setAttemptId] = useState(() => crypto.randomUUID());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  /** The last few sales rung up on this device, for reprinting from the Stream Deck. */
  const [recent, setRecent] = useState<RecentSale[]>([]);
  /** The customer popup was opened from the Stream Deck: put the cursor in the lookup box. */
  const [lookupFocus, setLookupFocus] = useState(false);
  // What's typed in the popups, shared with the Stream Deck (each starts fresh when its popup opens).
  const [customDraft, setCustomDraft] = useState<CustomDraft>(NO_CUSTOM);
  const [codeDraft, setCodeDraft] = useState<CodeDraft>(NO_CODE);
  const [orderDraft, setOrderDraft] = useState<OrderDraft>(NO_ORDER);
  const [staffDraft, setStaffDraft] = useState<StaffDraft>(NO_STAFF);
  const [priceQ, setPriceQ] = useState("");
  const [priceFocus, setPriceFocus] = useState<string | null>(null);
  const openedPanel = typeof panel === "string" ? panel : null;
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- a popup opens empty */
    if (openedPanel === "custom") setCustomDraft(NO_CUSTOM);
    if (openedPanel === "codes") setCodeDraft(NO_CODE);
    if (openedPanel === "order") setOrderDraft(NO_ORDER);
    if (openedPanel === "staff") setStaffDraft(NO_STAFF);
    if (openedPanel === "price") {
      setPriceQ("");
      setPriceFocus(null);
    }
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [openedPanel]);
  /** The register lock (PIN pad over everything). */
  const [lock, setLock] = useState<LockState>({ mode: "off", pin: "", first: "", error: null });
  /** The Stream Deck's number pad for the customer lookup. */
  const [lookup, setLookup] = useState<{ q: string; enter: number; status: "idle" | "busy" | "found" | "missing"; name: string | null }>({ q: "", enter: 0, status: "idle", name: null });
  const [link, setLink] = useState<PayLink | null>(null);
  const [order, setOrder] = useState<TakenOrder | null>(null);
  // For the reply handler, which is set up once.
  const orderRef = useRef<TakenOrder | null>(null);
  /** The cashier switched off this order's ticket. */
  const claimOff = useRef(false);
  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  const say = (text: string) => setToast({ id: Date.now(), text });
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // This device's brand, its source and the paired display.
  useEffect(() => {
    const b = store.get("brand") === "coastline" ? "coastline" : "lightlab";
    /* eslint-disable react-hooks/set-state-in-effect -- reading this device's saved settings once */
    setBrandState(b);
    setSource(store.get(`source:${b}`) ?? POS_BRANDS.find((x) => x.id === b)!.source);
    setRegisterId(store.get("register"));
    try {
      setQueueState(JSON.parse(store.get("offline-queue") ?? "[]"));
    } catch {}
    const m = store.get("market");
    setMarketId(m && markets.some((x) => x.id === m) ? m : null);
    setAskJoin(store.get("ask-join") !== "off");
    setAskFee(store.get("ask-fee") !== "off");
    if (lockedOn()) setLock({ mode: "locked", pin: "", first: "", error: null });
    try {
      setRecent(JSON.parse(store.get("recent") ?? "[]"));
    } catch {}
    // A device that's never chosen starts with the receipt on; after that it remembers (even all off).
    setSaleSlips((store.get("slips") ?? "receipt").split(",").filter((x): x is Slip => x === "receipt" || x === "gift"));
    setStaff(staffOn());
    markStaff(staffOn());
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, on load

  const shopProducts = products[brand];
  const productOf = useCallback((id: string) => shopProducts.find((p) => p.id === id), [shopProducts]);
  const hasPrints = files.length > 0;

  function setBrand(b: PosBrand) {
    if (b === brand) return;
    store.set("brand", b);
    setBrandState(b);
    setSource(store.get(`source:${b}`) ?? POS_BRANDS.find((x) => x.id === b)!.source);
    // The other shop's products and prints don't carry over.
    setLines([]);
    if (b === "lightlab") setFiles([]);
  }

  /** Today's market: themes the LightLab slips, and sales are recorded as coming from it. */
  function pickMarket(id: string) {
    const m = markets.find((x) => x.id === id) ?? null;
    store.set("market", m?.id ?? "");
    setMarketId(m?.id ?? null);
    const src = m?.id ?? POS_BRANDS.find((x) => x.id === "lightlab")!.source;
    store.set("source:lightlab", src);
    if (brand === "lightlab") setSource(src);
  }

  function setSlips(next: Slip[]) {
    setSaleSlips(next);
    store.set("slips", next.filter((x) => x !== "claim").join(","));
  }

  const cart: PosCartInput = useMemo(
    () => ({
      brand,
      items: toCartItems(files),
      products: lines.map((l) => ({ productId: l.productId, variantId: l.variantId, quantity: l.quantity, customText: l.customText || null, ...(l.choices.length ? { choices: l.choices } : {}) })),
      custom: custom.map(({ name, unitCents, quantity }) => ({ name, unitCents, quantity })),
      codes,
      email: customer.email.trim(),
      cardFee: pay === "LINK" && !!feeSettings && coverFee === true,
    }),
    [brand, files, lines, custom, codes, customer.email, pay, feeSettings, coverFee],
  );
  const empty = !files.length && !lines.length && !custom.length;

  // Server price, a moment after each change. With no answer, the register prices it itself (offline).
  useEffect(() => {
    if (empty) return;
    const ctl = new AbortController();
    let timedOut = false;
    const limit = setTimeout(() => {
      timedOut = true;
      ctl.abort();
    }, OFFLINE_AFTER_MS);
    const t = setTimeout(async () => {
      try {
        const res = await fetch("/api/admin/pos/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cart), signal: ctl.signal });
        const body = await res.json();
        setOffline(false);
        setQuote(res.ok ? body : { ok: false, error: body.error ?? "Couldn't price the cart.", lines: [], fees: [], discounts: [], rejected: [], totalCents: 0 });
        setQuotedFor(JSON.stringify(cart));
      } catch (e) {
        if ((e as Error).name === "AbortError" && !timedOut) return;
        setOffline(true);
        setQuote(offlineQuote(cart, shopProducts));
      } finally {
        clearTimeout(limit);
      }
    }, 220);
    return () => {
      clearTimeout(t);
      clearTimeout(limit);
      ctl.abort();
    };
  }, [cart, empty, shopProducts]);
  const shownQuote = empty ? null : quote;
  const total = shownQuote?.ok ? shownQuote.totalCents : null;
  // For the reply handler, which is set up once: the running total, who the customer is, and any reward already used.
  const live = useRef({ total: 0, member: null as typeof member, redeemed: null as RegisterRedeemed | null, registerId: null as string | null });
  useEffect(() => {
    live.current = { total: shownQuote?.totalCents ?? 0, member, redeemed, registerId };
  }, [shownQuote, member, redeemed, registerId]);
  /** Whose points we've already asked about this sale, so a second lookup doesn't ask again. */
  const askedRedeem = useRef<string | null>(null);
  /**
   * A customer with an account was found, by any lookup (the display's number
   * pad, the Customer button, the Stream Deck): with enough points for a
   * reward, the customer is asked which one to use today, or to save them.
   */
  const askRedeem = useCallback((email: string, name: string | null, points: number) => {
    const choices = registerPrizes().filter((p) => p.points <= points);
    if (!choices.length || live.current.redeemed || askedRedeem.current === email) return false;
    askedRedeem.current = email;
    setPopup({ id: popupId(), kind: "redeem", name, points, totalCents: live.current.total, prizes: choices });
    // No paired display: turn this iPad around to ask.
    if (!live.current.registerId) setFlip(true);
    return true;
  }, []);
  const tenderedCents = pay === "CASH" ? dollars(tendered) : null;

  // The greeting, only while the found customer is still the one on the sale.
  const greeting: PosGreeting | null = useMemo(() => (member && member.email === customer.email.trim().toLowerCase() ? { name: member.name, points: member.points, isNew: member.isNew } : null), [member, customer.email]);

  // What the customer sees.
  const screen: PosScreen = useMemo(() => {
    if (done) return { ...done.screen, popup };
    const base = { brand, popup, email: customer.email || undefined, orderFor: order?.firstName, needBy: order?.needBy ?? undefined, greeting: greeting ?? undefined };
    if (empty || !shownQuote) return { stage: "idle", ...base };
    return { stage: "cart", ...base, lines: shownQuote.lines, fees: shownQuote.fees, discounts: shownQuote.discounts, totalCents: shownQuote.totalCents, payment: pay, tenderedCents: tenderedCents != null && !Number.isNaN(tenderedCents) ? tenderedCents : null };
  }, [done, empty, shownQuote, brand, pay, tenderedCents, customer.email, popup, order, greeting]);

  // Push it to the paired display (lightly debounced so typing doesn't flood it).
  const lastPushed = useRef("");
  const clearReplyNext = useRef(false);
  useEffect(() => {
    if (!registerId) return;
    const json = JSON.stringify(screen);
    if (json === lastPushed.current) return;
    const t = setTimeout(async () => {
      const clearReply = clearReplyNext.current;
      clearReplyNext.current = false;
      const res = await fetch(`/api/admin/pos/registers/${registerId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ screen, clearReply }) }).catch(() => null);
      if (res?.status === 404) unpair(false);
      else if (res?.ok) lastPushed.current = json;
    }, 120);
    return () => clearTimeout(t);
  }, [screen, registerId]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The customer answered a popup (on the display, or on this iPad turned around). */
  const handleReply = useCallback((r: PosReply) => {
    setPopup((p) => (p?.id === r.popupId ? null : p));
    const taken = orderRef.current;
    if (r.kind === "order" && r.order && taken?.popupId === r.popupId) {
      // Their order form is in: the cart becomes what they chose, ready to take payment.
      const o = r.order;
      setLines(
        taken.items.map((item) => {
          const pick = o.lines.find((l) => l.key === item.key);
          return { key: item.key, productId: item.productId, variantId: pick?.variantId ?? null, quantity: item.quantity, customText: pick?.customText ?? "", choices: pick?.choices ?? [] };
        }),
      );
      setCustomer({ name: taken.firstName, email: o.email, phone: o.phone, notes: o.notes });
      setOrder({ ...taken, needBy: o.needBy });
      say(`${taken.firstName}'s order is in. Take payment by cash or e-Transfer.`);
      return;
    }
    if (r.kind === "fee-yes" || r.kind === "fee-no") {
      setCoverFee(r.kind === "fee-yes");
      say(r.kind === "fee-yes" ? "Customer chose to cover the card fee" : "Customer said no to the card fee");
      return;
    }
    if (r.kind === "dismiss" && taken && !taken.needBy && taken.popupId === r.popupId) {
      setOrder(null);
      say(`${taken.firstName} cancelled the order form`);
      return;
    }
    if (r.kind === "lookup" && r.email) {
      // Found by their phone number on the display: fill in the sale and greet them.
      const email = r.email.toLowerCase();
      setCustomer((c) => ({ ...c, email, name: r.name || c.name, phone: r.phone || c.phone }));
      setMember({ email, name: firstName(r.name), points: r.points ?? 0 });
      say(`Found ${r.name || email} · ${r.points ?? 0} points`);
      // Enough points for a reward: ask which one to use today (or save them).
      askRedeem(email, firstName(r.name), r.points ?? 0);
      return;
    }
    if (r.kind === "redeem" && r.prizeId) {
      // They picked a reward on the display: spend the points and add it to this sale.
      const m = live.current.member;
      if (!m) return;
      void fetch("/api/admin/pos/rewards", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: m.email, prizeId: r.prizeId }) })
        .then(async (res) => {
          const body = await res.json().catch(() => ({}));
          if (!res.ok) return say(body.error ?? "Couldn't use their points. Try from the Customer button.");
          setDone(null);
          setRedeemed({ code: body.code, label: body.label, email: m.email });
          setCodes((cs) => [...cs.filter((c) => c !== body.code), body.code]);
          setMember((x) => (x ? { ...x, points: body.points } : x));
          say(`${body.label} added for ${m.name ?? m.email}`);
        })
        .catch(() => say("No internet. Couldn't use their points."));
      return;
    }
    if (r.email) setCustomer((c) => ({ ...c, email: r.email!, name: c.name || r.name || "" }));
    if (r.kind === "email") say(`Receipt will go to ${r.email}`);
    if (r.kind === "join") say(r.created ? `${r.name || r.email} joined LightLab updates` : `${r.email} is already on the LightLab list (opted back in)`);
    if (r.kind === "account" && r.email) setMember({ email: r.email.toLowerCase(), name: firstName(r.name), points: 0, isNew: r.created });
    if (r.kind === "account") say(r.created ? `Welcome ${r.name || r.email}! Account made, sign-in link on its way.` : `${r.email} already has an account. Points go there.`);
    if (r.kind === "dismiss") say("Customer closed the popup");
  }, [askRedeem]);

  // Pick up answers from the paired display.
  const seenReply = useRef<string | null>(null);
  useEffect(() => {
    if (!registerId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/admin/pos/registers/${registerId}`, { cache: "no-store" });
        if (res.status === 404) return unpair(false);
        const body = (await res.json()) as { reply: PosReply | null; online: boolean };
        setOnline(body.online);
        const key = body.reply ? `${body.reply.popupId}:${body.reply.at}` : null;
        if (body.reply && key !== seenReply.current) {
          seenReply.current = key;
          handleReply(body.reply);
        }
      } catch {
        setOnline(false);
      }
      if (!stopped) timer = setTimeout(tick, 1200);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [registerId, handleReply]); // eslint-disable-line react-hooks/exhaustive-deps

  // On this iPad turned around: answers are handled here, then it comes back to the register.
  const flipReply: ReplyFn = async (a) => {
    if (a.kind === "lookup" && a.phone) {
      // Same as the display: an account by their phone number, or try again.
      const res = await fetch("/api/admin/pos/rewards", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: a.phone }) }).catch(() => null);
      const found = res?.ok ? ((await res.json()) as RewardsProfile) : null;
      if (!found?.hasAccount) return res && (res.ok || res.status === 404) ? "We couldn't find an account with that number." : "That didn't work. Try again.";
      handleReply({ popupId: a.popupId, kind: "lookup", email: found.email, name: found.name || undefined, phone: found.phone || a.phone, points: found.points, at: Date.now() });
      // Stay turned around when they have points to spend: the reward question comes next.
      if (askedRedeem.current === found.email.toLowerCase()) return null;
    } else if (a.kind === "redeem" && a.prizeId) {
      handleReply({ popupId: a.popupId, kind: "redeem", prizeId: a.prizeId, at: Date.now() });
    } else if (a.kind === "join" && a.email) {
      // Same as the display: the server adds them to the list.
      const res = await fetch("/api/admin/pos/join", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: a.email, name: a.name, source }) });
      const body = await res.json();
      if (!res.ok) return body.error ?? "That didn't work.";
      handleReply({ popupId: a.popupId, kind: "join", email: a.email, name: a.name, created: body.created, at: Date.now() });
    } else if (a.kind === "account" && a.email) {
      // Same as the display: the server makes the account.
      const res = await fetch("/api/admin/pos/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: a.email, name: a.name }) });
      const body = await res.json();
      if (!res.ok) return body.error ?? "That didn't work.";
      handleReply({ popupId: a.popupId, kind: "account", email: a.email, name: a.name, created: body.created, at: Date.now() });
    } else if (a.kind === "fee-yes" || a.kind === "fee-no") {
      // Stay turned around: the pay code shows next.
      handleReply({ popupId: a.popupId, kind: a.kind, at: Date.now() });
      return null;
    } else {
      handleReply({ popupId: a.popupId, kind: a.kind, email: a.order?.email ?? a.email, name: a.name, order: a.order, at: Date.now() });
    }
    setFlip(false);
    return null;
  };

  function unpair(tellServer = true) {
    if (tellServer && registerId) fetch(`/api/admin/pos/registers/${registerId}`, { method: "DELETE" }).catch(() => undefined);
    store.set("register", null);
    setRegisterId(null);
    lastPushed.current = "";
  }

  /** Put a popup in front of the customer: on the display, or by turning this iPad around. */
  function show(p: PosPopup) {
    setPopup(p);
    setPanel(null);
    if (!registerId) setFlip(true);
  }

  /** Start order: a fresh cart, then the order form on the display (or this iPad turned around). */
  function startOrder(firstName: string, picks: { product: ShopProductDto; quantity: number }[]) {
    newSale();
    const items: PosOrderItem[] = picks.map(({ product: p, quantity }) => ({
      key: crypto.randomUUID().slice(0, 12),
      productId: p.id,
      name: p.name,
      image: p.images[0],
      quantity,
      colours: p.variants.filter((v) => v.stock !== 0).map((v) => ({ id: v.id, name: v.name, hex: v.hex })),
      optionSets: p.optionSets.length ? p.optionSets : undefined,
      personalize: p.personalize,
    }));
    const id = popupId();
    setOrder({ firstName, items, popupId: id, needBy: null });
    show({ id, kind: "order", firstName, items, minDate: orderMinDate() });
  }

  function addProduct(p: ShopProductDto, variantId: string | null = null, customText = "", quantity = 1, picked?: string[]) {
    setDone(null);
    // Anything to choose (a colour, a name, a cord colour...) opens the options first.
    if ((needsVariant(p) && !variantId) || (p.personalize && !customText) || (p.optionSets.length && !picked)) return setPanel({ product: p });
    const choices = choiceIds(p, picked);
    setLines((ls) => {
      const same = ls.find((l) => l.productId === p.id && l.variantId === variantId && l.customText === customText && l.choices.join() === choices.join());
      return same ? ls.map((l) => (l === same ? { ...l, quantity: l.quantity + quantity } : l)) : [...ls, { key: crypto.randomUUID(), productId: p.id, variantId, quantity, customText, choices }];
    });
  }

  function newSale() {
    if (link) cancelLink(link);
    // The server only gives the points back if the coupon wasn't used.
    if (redeemed) fetch(`/api/admin/pos/rewards?code=${encodeURIComponent(redeemed.code)}`, { method: "DELETE" }).catch(() => undefined);
    setRedeemed(null);
    setLines([]);
    setCustom([]);
    setFiles([]);
    setCodes([]);
    setCustomer({ name: "", email: "", phone: "", notes: "" });
    setMember(null);
    askedRedeem.current = null;
    setPopup(null);
    setPay(null);
    setTendered("");
    setOpts({ handedOver: true, printTicket: false, emailCustomer: true });
    setQuote(null);
    setError(null);
    setDone(null);
    setFlip(false);
    setLink(null);
    setOrder(null);
    claimOff.current = false;
    askedJoin.current = false;
    setAttemptId(crypto.randomUUID());
    // Fresh stock counts on the tiles after a sale.
    if (done) router.refresh();
    seenReply.current = null;
    clearReplyNext.current = true;
  }

  // Prints still need printing: default to not handed over, with a ticket.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- follows whether the cart has prints
    setOpts((o) => ({ ...o, handedOver: !hasPrints, printTicket: hasPrints }));
  }, [hasPrints]);

  async function completeSale(payment: PosPayment, squarePaymentId: string | null = null) {
    if (!shownQuote?.ok) return;
    setError(null);
    if (payment === "CASH" && tenderedCents != null && (Number.isNaN(tenderedCents) || tenderedCents < shownQuote.totalCents)) return setError("That's less cash than the total.");
    setSaving(true);
    store.set(`source:${brand}`, source);
    const body: PosSaleInput = {
      attemptId,
      cart,
      expectedTotalCents: shownQuote.totalCents,
      payment,
      squarePaymentId,
      tenderedCents: payment === "CASH" ? tenderedCents : null,
      source,
      customer,
      ...opts,
      emailCustomer: opts.emailCustomer && !!customer.email.trim(),
      registerId,
      // Stand slips are LightLab's; an order gets its order ticket unless it was switched off.
      slips: brand !== "lightlab" ? [] : order?.needBy ? [...(claimOff.current ? [] : (["claim"] as Slip[])), ...saleSlips.filter((x) => x === "gift")] : saleSlips,
      // The receipt design is found by the market's name (the sale's source).
      marketId: null,
      ...(order?.needBy ? { order: { needBy: order.needBy }, handedOver: false, emailCustomer: true } : {}),
    };
    // Offline: keep it on this iPad and send it when the internet's back.
    const saveOffline = () => {
      const kept: PosSaleInput = { ...body, registerId: null, offline: { at: new Date().toISOString(), totalCents: shownQuote.totalCents } };
      // Added to what's saved right now (not this render's copy), so a send finishing at the same moment can't drop it.
      setQueue([...readQueue(), { body: kept, label: shownQuote.lines.map((l) => `${l.quantity} × ${l.name}`).join(", "), totalCents: shownQuote.totalCents, at: kept.offline!.at }]);
      const change = payment === "CASH" && tenderedCents != null ? tenderedCents - shownQuote.totalCents : null;
      const thanks: PosScreen = { stage: "done", brand, lines: shownQuote.lines, totalCents: shownQuote.totalCents, payment, email: customer.email || undefined, popup: null, greeting: greeting ?? undefined };
      setPopup(null);
      setPay(null);
      setDone({ orderId: "", orderNumber: "Saved on this iPad", changeCents: change, emailed: false, screen: thanks, offline: true });
    };
    if (offline || shownQuote.offline) {
      saveOffline();
      setSaving(false);
      return;
    }
    try {
      let res: Response;
      try {
        res = await fetch("/api/admin/pos/sale", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
      } catch (e) {
        // No answer at all: it may not have reached the site. Keep it here; the same attemptId means it can never be rung up twice.
        if (isNetworkError(e) && !squarePaymentId && !files.length && !codes.length) {
          setOffline(true);
          saveOffline();
          return;
        }
        throw e;
      }
      const out = await res.json();
      if (!res.ok) {
        if (out.quote) setQuote(out.quote);
        throw new Error(out.error ?? "Couldn't ring up the sale.");
      }
      const thanks: PosScreen = { stage: "done", brand, lines: shownQuote.lines, totalCents: shownQuote.totalCents, payment: squarePaymentId ? "LINK" : payment, email: customer.email || undefined, orderFor: order?.needBy ? order.firstName : undefined, needBy: order?.needBy ?? undefined, orderNumber: out.orderNumber, emailed: out.emailed, popup: null, greeting: greeting ?? undefined };
      lastPushed.current = JSON.stringify(thanks); // the server already showed it on the display
      setPopup(null);
      setPay(null);
      setLink(null);
      setDone({ orderId: out.orderId, orderNumber: out.orderNumber, changeCents: out.changeCents, emailed: out.emailed, screen: thanks });
      setRecent((r) => {
        const next = [{ orderId: out.orderId, orderNumber: out.orderNumber, totalCents: shownQuote.totalCents, at: new Date().toISOString() }, ...r.filter((x) => x.orderId !== out.orderId)].slice(0, 5);
        store.set("recent", JSON.stringify(next));
        return next;
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  // A sale just started (the first thing rung up): the paired display asks if they have an account, once per sale, unless we already know who it is.
  useEffect(() => {
    if (empty || askedJoin.current || !askJoin || !registerId || popup || order || customer.email) return;
    askedJoin.current = true;
    setPopup({ id: popupId(), kind: "lookup" });
  }, [empty, askJoin, registerId, popup, order, customer.email]);

  // Send sales kept offline, oldest first, whenever the internet might be back.
  const syncing = useRef(false);
  const sync = useCallback(async () => {
    if (syncing.current) return;
    const pending = readQueue();
    if (!pending.some((q) => !q.error)) return;
    syncing.current = true;
    const done = new Set<string>();
    const refused = new Map<string, string>();
    let sent = 0;
    try {
      for (const q of pending) {
        if (q.error) continue;
        try {
          const res = await fetch("/api/admin/pos/sale", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q.body), signal: AbortSignal.timeout(20_000) });
          const out = await res.json().catch(() => ({}));
          if (res.ok) {
            done.add(q.body.attemptId);
            sent++;
          } else if (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429) {
            // The site said no: keep it, with why, for the cashier to look at.
            refused.set(q.body.attemptId, out.error ?? "The site couldn't record this sale.");
          } else break;
        } catch {
          setOffline(true);
          break;
        }
      }
    } finally {
      syncing.current = false;
      // Sales rung up offline while this was sending were saved meanwhile: start from what's saved now, not the copy taken at the start.
      setQueue(readQueue().flatMap((q) => (done.has(q.body.attemptId) ? [] : refused.has(q.body.attemptId) ? [{ ...q, error: refused.get(q.body.attemptId) }] : [q])));
      if (sent) {
        setOffline(false);
        say(`${sent} offline sale${sent === 1 ? "" : "s"} sent`);
      }
    }
  }, [setQueue]);
  useEffect(() => {
    if (!queue.some((q) => !q.error)) return;
    void sync();
    const id = setInterval(() => void sync(), 15_000);
    window.addEventListener("online", sync);
    return () => {
      clearInterval(id);
      window.removeEventListener("online", sync);
    };
  }, [queue, sync]);

  // ----- Payment popups -----
  async function openPay(kind: PayKind) {
    if (!shownQuote?.ok) return;
    setError(null);
    setPay(kind);
    if (kind === "ETRANSFER" && links.etransferEmail) {
      setPopup({ id: popupId(), kind: "etransfer", sendTo: links.etransferEmail, amountCents: shownQuote.totalCents, message: `${brand === "lightlab" ? "LightLab" : "Coastline"} ${attemptId.slice(0, 4).toUpperCase()}` });
    }
    // A Square link is made once the total (with the card fee, if it's on) has been priced: see below.
  }

  // Scan to pay: make the Square link from the latest total. Remade when the fee is waived or put back.
  const linkMaking = useRef(false);
  useEffect(() => {
    if (pay !== "LINK" || link || linkMaking.current || !shownQuote?.ok || quotedFor !== JSON.stringify(cart)) return;
    // Card fee on: ask the customer first (on the display, or this iPad turned around). The link waits for the answer.
    if (feeSettings && coverFee == null) {
      if (feeAskedFor.current !== attemptId) {
        feeAskedFor.current = attemptId;
        show({ id: popupId(), kind: "fee-ask", feeCents: cardFeeFor(shownQuote.totalCents, feeSettings), why: cardFeeWhy(feeSettings) });
      }
      return;
    }
    linkMaking.current = true;
    const amountCents = shownQuote.totalCents;
    (async () => {
      try {
        const res = await fetch("/api/admin/pos/paylink", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ attemptId, amountCents, brand }) });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error ?? "Couldn't make the link.");
        const l = { ...body, amountCents } as PayLink;
        setLink(l);
        setPopup({ id: popupId(), kind: "card-link", url: l.url, amountCents: l.amountCents });
      } catch (err) {
        setError((err as Error).message);
      } finally {
        linkMaking.current = false;
      }
    })();
  }, [pay, link, shownQuote, quotedFor, cart, attemptId, brand, coverFee, feeSettings]); // eslint-disable-line react-hooks/exhaustive-deps
  const feeAskedFor = useRef<string | null>(null);

  /** The customer's answer (from the display, or told to the cashier): a fresh link is made with or without the fee. */
  function answerFee(cover: boolean | null) {
    if (link) cancelLink(link);
    setLink(null);
    if (popup?.kind === "card-link" || popup?.kind === "fee-ask") setPopup(null);
    if (cover == null) feeAskedFor.current = null;
    setCoverFee(cover);
  }

  function cancelLink(l: PayLink) {
    fetch(`/api/admin/pos/paylink?linkId=${encodeURIComponent(l.linkId)}`, { method: "DELETE" }).catch(() => undefined);
  }

  function closePay() {
    if (pay === "LINK" && link) cancelLink(link);
    if (popup?.kind === "card-link" || popup?.kind === "etransfer") setPopup(null);
    setLink(null);
    setPay(null);
    setCoverFee(null);
    feeAskedFor.current = null;
    setError(null);
  }

  // Watch the Square link; once it's paid, show it and ring up the sale.
  useEffect(() => {
    if (!link || pay !== "LINK") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/admin/pos/paylink?orderId=${encodeURIComponent(link.orderId)}`, { cache: "no-store" });
        const body = (await res.json()) as { paid: boolean; paymentId?: string };
        if (body.paid && body.paymentId) {
          stopped = true;
          setPopup((p) => (p?.kind === "card-link" ? { ...p, paid: true } : p));
          // Let the "Paid!" tick play on the display, then finish.
          setTimeout(() => completeSale("CARD", body.paymentId!), 1400);
          return;
        }
      } catch {}
      if (!stopped) timer = setTimeout(tick, 2000);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [link, pay]); // eslint-disable-line react-hooks/exhaustive-deps

  const productCount = (id: string) => lines.filter((l) => l.productId === id).reduce((n, l) => n + l.quantity, 0);
  const quoteLine = (key: string): PosLineView | undefined => shownQuote?.lines.find((l) => l.key === key);
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0) + custom.reduce((n, c) => n + c.quantity, 0) + files.reduce((n, f) => n + f.quantity, 0);

  // ----- Register lock -----
  function startLock() {
    if (lockPinSet()) {
      lockNow();
      setLock({ mode: "locked", pin: "", first: "", error: null });
    } else setLock({ mode: "set", pin: "", first: "", error: null });
  }
  const lockBusy = useRef(false);
  async function lockKey(k: string) {
    if (lockBusy.current || lock.mode === "off") return;
    if (k === "cancel") return lock.mode !== "locked" && setLock({ mode: "off", pin: "", first: "", error: null });
    if (k === "clear" || k === "back") return setLock((l) => ({ ...l, pin: k === "clear" ? "" : l.pin.slice(0, -1), error: null }));
    if (!/^\d$/.test(k)) return;
    const pin = lock.pin + k;
    if (pin.length < 4) return setLock((l) => ({ ...l, pin, error: null }));
    lockBusy.current = true;
    try {
      if (lock.mode === "set") setLock({ mode: "again", pin: "", first: pin, error: null });
      else if (lock.mode === "again") {
        if (pin !== lock.first) setLock({ mode: "set", pin: "", first: "", error: "Didn't match. Try again." });
        else {
          await setPinAndLock(pin);
          setLock({ mode: "locked", pin: "", first: "", error: null });
        }
      } else {
        const err = await unlock(pin, staff);
        setLock(err ? { mode: "locked", pin: "", first: "", error: err } : { mode: "off", pin: "", first: "", error: null });
        if (!err) say("Register unlocked");
      }
    } finally {
      lockBusy.current = false;
    }
  }
  // Typing the PIN on a keyboard works too.
  useEffect(() => {
    if (lock.mode === "off") return;
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) void lockKey(e.key);
      else if (e.key === "Backspace") void lockKey("back");
      else if (e.key === "Escape") void lockKey("cancel");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ----- Stream Deck -----
  const canPay = total != null && !(order && !order.needBy);
  const deckState: DeckState = {
    products: shopProducts.map((p) => {
      const left = p.variants.some((v) => v.stock != null) ? null : p.stock;
      return {
        id: p.id,
        name: p.name,
        priceCents: dealPrice(p, p.priceCents),
        image: p.images[0] ?? null,
        soldOut: left === 0 || (needsVariant(p) && p.variants.every((v) => v.stock === 0)),
        inSale: productCount(p.id),
        variants: p.variants.map((v) => ({ id: v.id, name: v.name, hex: v.hex, cents: dealPrice(p, unitPrice(p, v.id)), soldOut: v.stock === 0 })),
        optionSets: p.optionSets.map((set) => ({ id: set.id, name: set.name, choices: set.choices.map((c) => ({ id: c.id, name: c.name, hex: c.hex, cents: c.extraCents, soldOut: false })) })),
        personalize: !!p.personalize,
      };
    }),
    itemCount,
    totalCents: shownQuote?.ok ? shownQuote.totalCents : null,
    canPay,
    pay: done ? null : pay,
    saving,
    tenderedCents: tenderedCents != null && !Number.isNaN(tenderedCents) ? tenderedCents : null,
    linkPaid: popup?.kind === "card-link" && !!popup.paid,
    done: done ? { orderId: done.orderId, orderNumber: done.orderNumber, changeCents: done.changeCents, offline: !!done.offline } : null,
    panelOpen: panel !== null,
    customer: customer.name.trim().split(" ")[0] || customer.email.split("@")[0] || null,
    codes: codes.length,
    order: order?.firstName ?? null,
    payLinks: links.payLinks && !offline,
    etransfer: true,
    recent,
    panel: panel === null ? null : typeof panel === "object" || panel === "print" ? "other" : (panel as DeckPanelName),
    lookup: { open: panel === "customer", q: lookup.q, status: lookup.status, name: lookup.name },
    custom: { cents: Number.isNaN(dollars(customDraft.price) ?? NaN) ? null : dollars(customDraft.price), qty: customDraft.qty, named: !!customDraft.name.trim() },
    code: { code: codeDraft.code.replace(/\s/g, ""), pin: codeDraft.pin.replace(/^CP/i, ""), field: codeDraft.field },
    priceFocus,
    orderDraft: { qty: orderDraft.qty, named: !!orderDraft.name.trim() },
    sendTiles: sendTiles(brand, links, source).map((t) => ({ id: t.id, title: t.deck[0], sub: t.deck[1] })),
    showing: tileShowing(sendTiles(brand, links, source), popup),
    staff: { on: staff, step: staff || staffDraft.pin.length < 4 ? "pin" : "again", digits: staff || staffDraft.pin.length < 4 ? staffDraft.pin.length : staffDraft.again.length, error: staffDraft.error },
    feeAsk: pay === "LINK" && !!feeSettings && coverFee == null && !done,
    lock: { mode: lock.mode, digits: lock.pin.length, error: lock.error },
  };
  const deckActions: DeckActions = {
    addProduct: (id, picked) => {
      const p = productOf(id);
      if (!p || pay) return;
      if (done) newSale();
      if (picked) addProduct(p, picked.variantId, "", 1, picked.choices);
      else addProduct(p);
    },
    openPanel: (p) => {
      if (!pay) setPanel(p);
    },
    openLookup: () => {
      if (pay) return;
      setLookup({ q: "", enter: 0, status: "idle", name: null });
      setLookupFocus(true);
      setPanel("customer");
    },
    lookupType: (k) =>
      setLookup((l) => ({ ...l, status: "idle", q: k === "clear" ? "" : k === "back" ? l.q.slice(0, -1) : (l.q + k).slice(0, 15) })),
    lookupFind: () => setLookup((l) => (l.q.replace(/\D/g, "").length >= 3 ? { ...l, enter: l.enter + 1 } : l)),
    closePanel: () => setPanel(null),
    lock: () => lock.mode === "off" && !saving && startLock(),
    lockType: (k) => void lockKey(k),
    undoLast: () => {
      if (lines.length) {
        const last = lines[lines.length - 1];
        setLines((ls) => (last.quantity > 1 ? ls.map((l) => (l.key === last.key ? { ...l, quantity: l.quantity - 1 } : l)) : ls.filter((l) => l.key !== last.key)));
      } else if (custom.length) setCustom((cs) => cs.slice(0, -1));
      else if (files.length) setFiles((fs) => fs.slice(0, -1));
    },
    pay: (kind) => {
      if (!canPay || pay) return;
      setPanel(null);
      void openPay(kind);
    },
    tender: (cents) => setTendered(cents == null ? "" : (cents / 100).toFixed(2)),
    customType: (k) =>
      setCustomDraft((d) => {
        const c = centsTyped(dollars(d.price), k);
        return { ...d, price: c == null ? "" : (c / 100).toFixed(2) };
      }),
    customQty: () => setCustomDraft((d) => ({ ...d, qty: d.qty >= 9 ? 1 : d.qty + 1 })),
    customAdd: () => {
      const cents = dollars(customDraft.price);
      if (!customDraft.name.trim() || cents == null || Number.isNaN(cents)) return;
      setDone(null);
      setCustom((l) => [...l, { name: customDraft.name.trim(), unitCents: cents, quantity: customDraft.qty, key: crypto.randomUUID() }]);
      setPanel(null);
    },
    codeType: (k) =>
      setCodeDraft((d) => {
        const field = d.field === "pin" ? d.pin.replace(/^CP/i, "") : d.code;
        const next = k === "clear" ? "" : k === "back" ? field.slice(0, -1) : (field + k).slice(0, d.field === "pin" ? 5 : 16);
        return d.field === "pin" ? { ...d, pin: next ? `CP${next}` : "" } : { ...d, code: next };
      }),
    codeField: () => setCodeDraft((d) => ({ ...d, field: d.field === "pin" ? "code" : "pin" })),
    codeApply: () => {
      if (!codeDraft.code.trim() || codes.length >= 4) return;
      setCodes(withCode(codes, codeDraft.code, codeDraft.pin));
      setCodeDraft(NO_CODE);
    },
    priceFocus: (id) => {
      setPriceFocus(id);
      setPriceQ(id ? (productOf(id)?.name ?? "") : "");
    },
    orderBump: (id) => setOrderDraft((d) => bumpOrder(d, id, 1)),
    orderUndo: () =>
      setOrderDraft((d) => {
        const last = d.taps[d.taps.length - 1];
        return last ? { ...bumpOrder(d, last, -1), taps: d.taps.slice(0, -1) } : d;
      }),
    orderSend: () => {
      const picks = orderPicks(shopProducts, orderDraft);
      if (picks.length && orderDraft.name.trim()) startOrder(orderDraft.name.trim().split(/\s+/)[0], picks);
    },
    send: (id) => {
      const t = sendTiles(brand, links, source).find((x) => x.id === id);
      if (t) show(t.popup());
    },
    sendClear: () => setPopup(null),
    staffType: (k) =>
      setStaffDraft((d) => {
        const picking = !staff && d.pin.length >= 4;
        const field = picking ? d.again : d.pin;
        const next = k === "clear" ? "" : k === "back" ? field.slice(0, -1) : /^\d$/.test(k) ? (field + k).slice(0, 4) : field;
        const out = picking ? { ...d, again: next, error: null } : { ...d, pin: next, error: null };
        // All typed: check it (unlocking needs 4, picking a new one needs it twice).
        const ready = staff ? out.pin.length === 4 : out.pin.length === 4 && out.again.length === 4;
        return ready && next !== field ? { ...out, submit: out.submit + 1 } : out;
      }),
    fee: (cover) => answerFee(cover),
    finish: () => {
      if (pay && pay !== "LINK" && !saving) void completeSale(pay);
    },
    cancelPay: () => {
      if (!saving) closePay();
    },
    newSale,
    reprint: async (orderId, slip) => {
      const form = new FormData();
      form.set("orderId", orderId);
      form.set("slip", slip);
      try {
        await printStandSlipAction(form);
        say(`${slip === "gift" ? "Gift receipt" : slip === "claim" ? "Order ticket" : "Receipt"} sent to the printer`);
        return null;
      } catch {
        say("Couldn't reach the printer. Check the internet.");
        return "failed";
      }
    },
  };

  return (
    <div className="space-y-4">
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-bold">Register</h1>
          <div className="w-64">
            <Segmented label="Selling as" value={brand} onChange={setBrand} options={POS_BRANDS.map((b) => ({ value: b.id, label: b.name }))} />
          </div>
          {brand === "lightlab" && markets.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-muted">
              Market
              <select className="rounded-full border border-line bg-surface px-3 py-1.5 text-fg" value={marketId ?? ""} onChange={(e) => pickMarket(e.target.value)}>
                <option value="">None</option>
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!staff && (
            <label className="flex items-center gap-2 text-sm text-muted" title="When a sale starts, the paired display asks for their phone number to find their account">
              <input
                type="checkbox"
                checked={askJoin}
                onChange={(e) => {
                  setAskJoin(e.target.checked);
                  store.set("ask-join", e.target.checked ? null : "off");
                }}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Check if they have an acct with us
            </label>
          )}
          {!staff && links.cardFee && (
            <label className="flex items-center gap-2 text-sm text-muted" title="Scan to pay asks the customer to cover the card processing fee. Off: never asked, no fee added.">
              <input
                type="checkbox"
                checked={askFee}
                onChange={(e) => {
                  setAskFee(e.target.checked);
                  store.set("ask-fee", e.target.checked ? null : "off");
                  setCoverFee(null);
                }}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Ask to cover card fees
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StandDeck state={deckState} actions={deckActions} />
          <Button variant="ghost" size="sm" onClick={startLock}>
            Lock
          </Button>
          <DisplayControl locked={staff} registerId={registerId} online={online} onPaired={(id) => { store.set("register", id); setRegisterId(id); lastPushed.current = ""; say("Display paired"); }} onUnpair={() => unpair()} onFlip={() => setFlip(true)} />
          {staff ? (
            <button type="button" onClick={() => setPanel("staff")} className="flex items-center gap-1.5 rounded-full border border-accent-line bg-accent-soft px-3 py-1.5 text-sm font-semibold">
              🔒 Staff mode
            </button>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setPanel("staff")}>
              Staff mode
            </Button>
          )}
        </div>
      </div>

      <AnimatePresence>
        {(popup?.kind === "join" || popup?.kind === "lookup") && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent-line bg-accent-soft p-3">
            <p className="text-sm">
              {popup.kind === "lookup" ? (
                <>
                  <span className="font-semibold">👤 The customer sees &ldquo;Shopped with us before?&rdquo;</span>
                  <span className="text-muted"> (phone number pad). Keep ringing up; if they have an account it fills in here.</span>
                </>
              ) : (
                <>
                  <span className="font-semibold">💌 The customer sees &ldquo;Join LightLab updates&rdquo;</span>
                  <span className="text-muted"> (name and email). Keep ringing up; their answer pops up here.</span>
                </>
              )}
            </p>
            <Button size="sm" variant="secondary" onClick={() => setPopup(null)}>
              Dismiss
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
      <OfflineBanner offline={offline} queue={queue} onSend={() => void sync()} onDrop={staff ? undefined : (i) => setQueue(queue.filter((_, j) => j !== i))} onRetry={(i) => setQueue(queue.map((q, j) => (j === i ? { ...q, error: undefined } : q)))} />

      <div className="grid gap-4 lg:grid-cols-[1fr_420px]">
        {/* Tiles */}
        <div className="space-y-4">
          <div className={cn("grid gap-3", brand === "coastline" ? "grid-cols-2 sm:grid-cols-7" : "grid-cols-2 sm:grid-cols-6")}>
            <ActionTile icon="📝" label={order ? `Order: ${order.firstName}` : "Start order"} active={!!order} onClick={() => setPanel("order")} />
            <ActionTile icon="＋" label="Custom item" onClick={() => setPanel("custom")} />
            {brand === "coastline" && <ActionTile icon="⬡" label="Print from file" badge={files.length || undefined} onClick={() => setPanel("print")} />}
            <ActionTile icon="🎟" label="Code or gift card" badge={codes.length || undefined} onClick={() => setPanel("codes")} />
            <ActionTile icon="👤" label={customer.name || customer.email ? (customer.name || customer.email).split("@")[0] : "Customer"} active={!!(customer.name || customer.email)} onClick={() => (setLookupFocus(false), setPanel("customer"))} />
            <ActionTile icon="📺" label="Send to display" active={!!popup} onClick={() => setPanel("send")} />
            <ActionTile icon="🔍" label="Price check" onClick={() => setPanel("price")} />
          </div>

          {shopProducts.length ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
              {shopProducts.map((p, i) => {
                const left = p.variants.some((v) => v.stock != null) ? null : p.stock;
                const n = productCount(p.id);
                return (
                  <motion.button
                    key={p.id}
                    type="button"
                    layout
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: Math.min(i * 0.025, 0.3) }}
                    whileTap={{ scale: 0.93 }}
                    onClick={() => addProduct(p)}
                    disabled={left === 0}
                    className={cn("relative overflow-hidden rounded-3xl border bg-surface text-left transition-colors disabled:opacity-35", n ? "border-accent-line" : "border-line hover:border-line-strong")}
                  >
                    <div className="aspect-square bg-surface-strong">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.images[0] ? <img src={p.images[0]} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center font-display text-4xl text-faint">{p.name.charAt(0)}</span>}
                    </div>
                    <div className="p-3">
                      <p className="truncate font-semibold">{p.name}</p>
                      <p className="text-sm text-muted">
                        {p.standDealCents ? <span className="mr-1 text-faint line-through">{money(p.priceCents)}</span> : null}
                        <span className={cn(p.standDealCents && "font-semibold text-success")}>{money(dealPrice(p, p.priceCents))}</span>
                        {needsVariant(p) && " +"}
                        {left != null && <span className={cn("ml-1", left <= 2 && "text-warning")}>· {left} left</span>}
                      </p>
                    </div>
                    {p.standDealCents ? <span className="absolute left-2 top-2 rounded-full bg-success px-2.5 py-0.5 text-xs font-bold text-white shadow">Today&apos;s deal</span> : null}
                    <AnimatePresence>
                      {n > 0 && (
                        <motion.span key={n} initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: "spring", stiffness: 600, damping: 18 }} className="absolute right-2 top-2 grid h-9 min-w-9 place-items-center rounded-full bg-accent px-2 font-bold text-accent-ink shadow-lg">
                          {n}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </motion.button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-3xl border border-dashed border-line p-10 text-center text-muted">No {brand === "lightlab" ? "LightLab" : "Coastline shop"} products yet. Custom items still work.</p>
          )}
        </div>

        {/* Ticket */}
        <div className="lg:sticky lg:top-4 lg:self-start">
          <div className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-3xl border border-line bg-elev">
            <div className="flex items-center justify-between px-5 pt-4">
              <h2 className="font-display text-lg font-semibold">
                {order ? `Order for ${order.firstName}` : "Sale"} {itemCount > 0 && <span className="text-muted">· {itemCount}</span>}
              </h2>
              {(!empty || order) && (
                <button type="button" onClick={newSale} className="text-sm text-muted hover:text-danger">
                  Clear
                </button>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
              {order && !order.needBy ? (
                <div className="grid place-items-center gap-3 py-12 text-center text-muted">
                  <motion.span animate={{ rotate: [0, -8, 8, 0] }} transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }} className="text-4xl">
                    📝
                  </motion.span>
                  <p className="text-sm">Waiting for {order.firstName} to fill in the order form.</p>
                  <div className="flex gap-2">
                    {!registerId && (
                      <Button size="sm" variant="secondary" onClick={() => setFlip(true)}>
                        Turn it around
                      </Button>
                    )}
                    {popup?.id !== order.popupId && (
                      <Button size="sm" variant="secondary" onClick={() => show({ id: order.popupId, kind: "order", firstName: order.firstName, items: order.items, minDate: orderMinDate() })}>
                        Show the form again
                      </Button>
                    )}
                  </div>
                </div>
              ) : empty ? (
                <div className="grid place-items-center py-14 text-center text-muted">
                  <motion.span animate={{ y: [0, -6, 0] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} className="text-4xl">
                    🛍
                  </motion.span>
                  <p className="mt-2 text-sm">Tap a product to start.</p>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  <AnimatePresence initial={false}>
                    {files.map((f, i) => (
                      <TicketRow key={f.key} line={quoteLine(`print-${i}`) ?? { key: f.key, kind: "print", name: f.upload.name, quantity: f.quantity, cents: null }} onQty={(q) => setFiles((fs) => fs.map((x) => (x.key === f.key ? { ...x, quantity: q } : x)))} onRemove={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))} />
                    ))}
                    {lines.map((l, i) => {
                      const p = productOf(l.productId);
                      if (!p) return null;
                      return <TicketRow key={l.key} line={quoteLine(`product-${i}`) ?? { key: l.key, kind: "product", name: p.name, quantity: l.quantity, cents: null, image: p.images[0] }} onQty={(q) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, quantity: q } : x)))} onRemove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />;
                    })}
                    {custom.map((c, i) => (
                      <TicketRow key={c.key} line={quoteLine(`custom-${i}`) ?? { key: c.key, kind: "custom", name: c.name, quantity: c.quantity, cents: c.unitCents * c.quantity }} onQty={(q) => setCustom((cs) => cs.map((x) => (x.key === c.key ? { ...x, quantity: q } : x)))} onRemove={() => setCustom((cs) => cs.filter((x) => x.key !== c.key))} />
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </div>

            {shownQuote && (
              <div className="border-t border-line px-5 py-3 text-sm">
                {shownQuote.fees.map((f) => <Row key={f.label} label={f.label} value={money(f.cents)} />)}
                {shownQuote.discounts.map((d) => <Row key={d.label} label={d.label} value={`−${money(d.cents)}`} good />)}
                {shownQuote.error && <p className="mt-1 text-danger">{shownQuote.error}</p>}
                <div className="mt-1 flex items-baseline justify-between">
                  <span className="font-semibold">Total</span>
                  <AnimatedMoney cents={shownQuote.totalCents} className="font-display text-4xl font-bold" />
                </div>
                {(customer.email || customer.name) && <p className="mt-1 truncate text-xs text-faint">For {[customer.name, customer.email, customer.phone].filter(Boolean).join(" · ")}</p>}
                {order?.needBy && <p className="mt-1 text-xs text-accent-text">Ready by {formatPickup(order.needBy, null, pickup)} · paid now, made later</p>}
                {order?.needBy && customer.notes && <p className="mt-1 line-clamp-2 text-xs text-muted">“{customer.notes}”</p>}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 border-t border-line p-3">
              {PAY_TILES.filter((t) => (order ? t.id === "CASH" || t.id === "ETRANSFER" : t.id !== "LINK" || (links.payLinks && !offline))).map((t) => (
                <motion.button
                  key={t.id}
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  disabled={total == null || (t.id === "LINK" && (total ?? 0) < 100) || (!!order && !order.needBy)}
                  onClick={() => openPay(t.id)}
                  title={t.hint}
                  className="flex flex-col items-center gap-1 rounded-2xl border border-line bg-surface px-2 py-3 text-sm font-semibold transition-colors hover:border-accent-line hover:bg-surface-strong disabled:opacity-35"
                >
                  <span className="text-2xl" aria-hidden>
                    {t.icon}
                  </span>
                  {t.label}
                </motion.button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <RegisterLock lock={lock} onKey={(k) => void lockKey(k)} onCancel={() => void lockKey("cancel")} onForgot={forgetLock} />

      {/* ----- Popups ----- */}
      <Modal open={panel === "custom"} onClose={() => setPanel(null)} title="Custom item">
        <CustomForm
          draft={customDraft}
          setDraft={setCustomDraft}
          onAdd={(c) => {
            setDone(null);
            setCustom((l) => [...l, { ...c, key: crypto.randomUUID() }]);
            setPanel(null);
          }}
        />
      </Modal>

      <Modal open={panel === "print"} onClose={() => setPanel(null)} title="Print from a file" wide footer={<Button className="w-full" onClick={() => setPanel(null)}>Done</Button>}>
        <PrintFiles files={files} onChange={setFiles} options={printOptions} onError={setError} />
      </Modal>

      <Modal open={panel === "codes"} onClose={() => setPanel(null)} title="Coupon or gift card">
        <CodesForm codes={codes} rejected={shownQuote?.rejected ?? []} onChange={setCodes} draft={codeDraft} setDraft={setCodeDraft} />
      </Modal>

      <Modal open={panel === "customer"} onClose={() => (setPanel(null), setLookupFocus(false))} title="Customer" footer={<Button className="w-full" onClick={() => setPanel(null)}>Done</Button>}>
        <div className="grid gap-3">
          <RegisterRewards
            autoFocus={lookupFocus}
            pad={{ q: lookup.q, setQ: (q) => setLookup((l) => ({ ...l, q, status: "idle" })), enter: lookup.enter, onResult: (r) => setLookup((l) => ({ ...l, status: r.status, name: r.name ?? null })) }}
            redeemed={redeemed}
            onUse={(p) => {
              setCustomer((c) => ({ ...c, name: p.name || c.name, email: p.email, phone: p.phone || c.phone }));
              // Only people with an account get a hello on the display (not someone we've only seen on an old order),
              // and the points question, same as when they find themselves on the display.
              setMember(p.hasAccount ? { email: p.email.toLowerCase(), name: firstName(p.name), points: p.points } : null);
              if (p.hasAccount && askRedeem(p.email.toLowerCase(), firstName(p.name), p.points)) {
                setPanel(null);
                say(`Asking ${firstName(p.name) ?? "them"} which reward to use`);
              }
            }}
            onRedeem={(r) => {
              setDone(null);
              // Picked here instead: the question on the display goes away.
              setPopup((x) => (x?.kind === "redeem" ? null : x));
              setRedeemed(r);
              setCodes((cs) => [...cs.filter((c) => c !== r.code), r.code]);
            }}
            onUndo={() => {
              if (redeemed) setCodes((cs) => cs.filter((c) => c !== redeemed.code));
              setRedeemed(null);
            }}
          />
          <Field label="Name">
            <input className={input} value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} />
          </Field>
          <Field label="Email (for the receipt and rewards)">
            <input className={input} type="email" value={customer.email} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} />
          </Field>
          <Field label="Phone">
            <input className={input} type="tel" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} />
          </Field>
          <Field label="Notes">
            <input className={input} value={customer.notes} maxLength={1000} onChange={(e) => setCustomer({ ...customer, notes: e.target.value })} />
          </Field>
          <Field label="Where's it from?">
            <input className={input} value={source} maxLength={60} onChange={(e) => setSource(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => show({ id: popupId(), kind: "email" })}>
              Let them type it
            </Button>
            <Button variant="secondary" onClick={() => show({ id: popupId(), kind: "account" })}>
              Join rewards
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={panel === "order"} onClose={() => setPanel(null)} title="Start an order" wide>
        <StartOrder
          draft={orderDraft}
          setDraft={setOrderDraft}
          products={shopProducts}
          current={order}
          hasDisplay={!!registerId}
          onStart={startOrder}
          onCancel={() => {
            newSale();
            setPanel(null);
          }}
        />
      </Modal>

      <Modal open={panel === "price"} onClose={() => setPanel(null)} title="Price check" wide>
        <PriceCheck
          search={{ q: priceQ, setQ: (q) => (setPriceQ(q), setPriceFocus(null)) }}
          products={shopProducts}
          staff={staff}
          onAdd={(p) => {
            setPanel(null);
            addProduct(p);
          }}
          onDeal={async (p, offCents) => {
            const res = await fetch("/api/admin/pos/deal", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: p.id, offCents }) }).catch(() => null);
            if (!res?.ok) return ((await res?.json().catch(() => ({})))?.error as string | undefined) ?? "Couldn't save the deal. Check the internet.";
            say(offCents ? `${p.name} is today's deal` : `Deal on ${p.name} ended`);
            router.refresh();
            return null;
          }}
        />
      </Modal>

      <Modal open={panel === "staff"} onClose={() => setPanel(null)} title={staff ? "Leave staff mode" : "Staff mode"}>
        {panel === "staff" && (
          <StaffMode
            draft={staffDraft}
            setDraft={setStaffDraft}
            on={staff}
            onChange={(on) => {
              setStaff(on);
              setPanel(null);
              say(on ? "Locked to staff mode" : "Staff mode off");
            }}
          />
        )}
      </Modal>

      <Modal open={panel === "send"} onClose={() => setPanel(null)} title="Send to the display" wide>
        <SendPanel brand={brand} popup={popup} links={links} onSend={show} onClear={() => setPopup(null)} hasDisplay={!!registerId} source={source} />
      </Modal>

      <Modal open={typeof panel === "object" && panel !== null} onClose={() => setPanel(null)} title={typeof panel === "object" && panel ? panel.product.name : ""}>
        {typeof panel === "object" && panel && (
          <ProductOptions
            product={panel.product}
            onAdd={(variantId, text, qty, choices) => {
              addProduct(panel.product, variantId, text, qty, choices);
              setPanel(null);
            }}
          />
        )}
      </Modal>

      <Modal open={!!pay && !done} onClose={saving ? undefined : closePay} title={PAY_TILES.find((t) => t.id === pay)?.label} footer={pay && pay !== "LINK" ? <PayFooter opts={opts} setOpts={setOpts} hasEmail={!!customer.email.trim()} isOrder={!!order} slips={brand === "lightlab" ? { on: saleSlips, set: setSlips, claimOff } : null} /> : undefined}>
        {total != null && pay && (
          <div className="space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="text-muted">Total</span>
              <AnimatedMoney cents={total} className="font-display text-4xl font-bold" />
            </div>
            {pay === "CASH" && <CashTender totalCents={total} value={tendered} onChange={setTendered} />}
            {pay === "CARD" && <p className="text-muted">Take the card on your reader. Once it&apos;s approved, finish here.</p>}
            {pay === "OTHER" && <p className="text-muted">Paid some other way? Note it in the customer notes, then finish here.</p>}
            {pay === "ETRANSFER" &&
              (links.etransferEmail && popup?.kind === "etransfer" ? (
                <div className="space-y-2 rounded-2xl bg-surface p-4 text-sm">
                  <Row label="Send to" value={popup.sendTo} />
                  <Row label="Amount" value={money(popup.amountCents)} />
                  <Row label="Message" value={popup.message} />
                  <p className="pt-1 text-faint">{registerId ? "Showing on the display." : "Turn the iPad around to show them."} Finish once they show you the confirmation.</p>
                </div>
              ) : (
                <p className="text-muted">Set ETRANSFER_EMAIL on the server to show where to send it.</p>
              ))}
            {pay === "LINK" && feeSettings && !(popup?.kind === "card-link" && popup.paid) && (
              <div className="rounded-2xl bg-surface p-3 text-sm">
                <p className="font-medium">Card processing fee</p>
                <p className="text-xs text-muted">
                  {coverFee == null
                    ? "Asking the customer if they'd like to cover it. Or tap their answer:"
                    : coverFee
                      ? `They chose to cover it: ${money(shownQuote?.lines.find((l) => l.key === "card-fee")?.cents ?? 0)} added.`
                      : "They said no thanks. No fee added."}
                </p>
                <div className="mt-2 flex gap-2">
                  {coverFee == null ? (
                    <>
                      <button type="button" onClick={() => answerFee(true)} className="rounded-full border border-line px-3 py-1 text-xs font-semibold hover:border-accent-line">
                        Yes, cover it
                      </button>
                      <button type="button" onClick={() => answerFee(false)} className="rounded-full border border-line px-3 py-1 text-xs font-semibold hover:border-accent-line">
                        No thanks
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => answerFee(null)} className="text-xs text-muted underline underline-offset-4 hover:text-fg">
                      Ask again
                    </button>
                  )}
                </div>
              </div>
            )}
            {pay === "LINK" && <LinkPanel link={link} paid={popup?.kind === "card-link" && !!popup.paid} hasDisplay={!!registerId} onShow={() => setFlip(true)} />}
            {error && (
              <motion.p initial={{ x: -6 }} animate={{ x: [0, -6, 6, 0] }} role="alert" className="rounded-2xl bg-danger/10 p-3 text-sm text-danger">
                {error}
              </motion.p>
            )}
            {pay !== "LINK" && (
              <Button size="lg" className="w-full" disabled={saving} onClick={() => completeSale(pay as PosPayment)}>
                {saving ? "Ringing up..." : pay === "CASH" ? "Cash received, finish" : pay === "ETRANSFER" ? "Got the confirmation, finish" : "Finish sale"}
              </Button>
            )}
            {pay !== "LINK" && (pay === "ETRANSFER" || pay === "CASH") && !registerId && (
              <Button variant="ghost" className="w-full" onClick={() => setFlip(true)}>
                Show the customer
              </Button>
            )}
          </div>
        )}
      </Modal>

      <Modal open={!!done && !flip}>
        {done && <SaleDone done={done} staff={staff} onNew={newSale} onShowThanks={() => setFlip(true)} />}
      </Modal>

      {!pay && error && !done && (
        <div className="fixed bottom-6 left-1/2 z-[150] -translate-x-1/2 rounded-full bg-danger px-5 py-2.5 text-sm font-medium text-white shadow-xl" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
      <AnimatePresence>
        {toast && (
          <motion.div key={toast.id} initial={{ opacity: 0, y: 30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20 }} className="fixed bottom-6 left-1/2 z-[350] -translate-x-1/2 rounded-full border border-line bg-elev px-5 py-3 text-sm font-medium shadow-2xl">
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Above every cashier popup: the customer only sees their screen. */}
      {flip && (
        <div className="relative z-[400]">
          <CustomerScreen screen={screen} onReply={flipReply} corner={<HoldToReturn onDone={() => setFlip(false)} />} />
        </div>
      )}
    </div>
  );
}

/** Paired display status, pairing by code, or "use this iPad". */
function DisplayControl({ locked, registerId, online, onPaired, onUnpair, onFlip }: { /** Staff mode: no pairing or unpairing. */ locked: boolean; registerId: string | null; online: boolean; onPaired: (id: string) => void; onUnpair: () => void; onFlip: () => void }) {
  const [pairing, setPairing] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  async function pair(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/admin/pos/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
    const body = await res.json();
    if (!res.ok) return setError(body.error ?? "Couldn't pair.");
    setPairing(false);
    setCode("");
    onPaired(body.registerId);
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {registerId ? (
        <>
          <span className="flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5">
            <motion.span className={cn("h-2.5 w-2.5 rounded-full", online ? "bg-success" : "bg-danger")} animate={online ? { opacity: [1, 0.4, 1] } : {}} transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" }} />
            {online ? "Display connected" : "Display not responding"}
          </span>
          {!locked && (
            <button type="button" onClick={onUnpair} className="text-muted hover:text-fg">
              Unpair
            </button>
          )}
        </>
      ) : locked ? null : (
        <>
          <Button variant="secondary" size="sm" onClick={() => setPairing(true)}>
            Pair a display
          </Button>
          <Link href="/pos" target="_blank" className="text-muted underline-offset-4 hover:text-fg hover:underline">
            Open display
          </Link>
        </>
      )}
      <Button variant="ghost" size="sm" onClick={onFlip}>
        Turn to customer
      </Button>
      <Modal open={pairing} onClose={() => setPairing(false)} title="Pair a display">
        <form onSubmit={pair} className="space-y-4">
          <p className="text-muted">Open coastlineprints.ca/pos on the customer&apos;s tablet and type the code it shows.</p>
          <input autoFocus className={cn(input, "h-16 text-center font-mono text-3xl uppercase tracking-[0.3em]")} placeholder="CODE" value={code} onChange={(e) => setCode(e.target.value)} maxLength={8} aria-label="Code on the display" />
          {error && <p className="text-danger">{error}</p>}
          <Button type="submit" size="lg" className="w-full" disabled={code.replace(/\W/g, "").length < 6}>
            Pair
          </Button>
        </form>
      </Modal>
    </div>
  );
}

function ActionTile({ icon, label, badge, active, onClick }: { icon: string; label: string; badge?: number; active?: boolean; onClick: () => void }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.93 }} whileHover={{ y: -2 }} onClick={onClick} className={cn("relative flex min-h-24 flex-col justify-between rounded-3xl border p-4 text-left transition-colors", active ? "border-accent-line bg-accent-soft" : "border-line bg-surface hover:border-line-strong")}>
      <span className="text-2xl" aria-hidden>
        {icon}
      </span>
      <span className="truncate font-semibold">{label}</span>
      {badge != null && <span className="absolute right-3 top-3 grid h-7 min-w-7 place-items-center rounded-full bg-accent px-1.5 text-sm font-bold text-accent-ink">{badge}</span>}
    </motion.button>
  );
}

function TicketRow({ line, onQty, onRemove }: { line: PosLineView; onQty: (q: number) => void; onRemove: () => void }) {
  return (
    <motion.li layout initial={{ opacity: 0, x: 24, scale: 0.95 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -24, height: 0 }} transition={{ type: "spring", stiffness: 500, damping: 34 }} className="flex items-center gap-3 rounded-2xl bg-surface p-2">
      <Thumb line={line} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{line.name}</p>
        {line.error ? <p className="truncate text-xs text-danger">{line.error}</p> : line.detail && <p className="truncate text-xs text-faint">{line.detail}</p>}
      </div>
      <div className="flex items-center rounded-full bg-bg">
        <button type="button" aria-label="One less" onClick={() => (line.quantity > 1 ? onQty(line.quantity - 1) : onRemove())} className="grid h-8 w-8 place-items-center text-muted hover:text-fg">
          {line.quantity > 1 ? "−" : "🗑"}
        </button>
        <motion.span key={line.quantity} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="w-5 text-center text-sm tabular-nums">
          {line.quantity}
        </motion.span>
        <button type="button" aria-label="One more" onClick={() => onQty(Math.min(99, line.quantity + 1))} className="grid h-8 w-8 place-items-center text-muted hover:text-fg">
          +
        </button>
      </div>
      <span className="w-16 text-right font-mono text-sm">{line.cents == null ? "..." : money(line.cents)}</span>
    </motion.li>
  );
}

/**
 * Start order, the cashier's half: what they're ordering and their first
 * name. The customer chooses colours and the rest on the display.
 */
type OrderDraft = { qty: Record<string, number>; name: string; /** Product ids in the order they were tapped, for the deck's Undo. */ taps: string[] };
const NO_ORDER: OrderDraft = { qty: {}, name: "", taps: [] };
const bumpOrder = (d: OrderDraft, id: string, by: number): OrderDraft => {
  const n = Math.max(0, Math.min(20, (d.qty[id] ?? 0) + by));
  return { ...d, qty: { ...d.qty, [id]: n }, taps: by > 0 && n > (d.qty[id] ?? 0) ? [...d.taps, id] : d.taps };
};
const orderPicks = (products: ShopProductDto[], d: OrderDraft) => products.filter((p) => d.qty[p.id]).map((p) => ({ product: p, quantity: d.qty[p.id] }));

function StartOrder({ products, current, hasDisplay, onStart, onCancel, draft, setDraft }: { products: ShopProductDto[]; current: TakenOrder | null; hasDisplay: boolean; onStart: (firstName: string, picks: { product: ShopProductDto; quantity: number }[]) => void; onCancel: () => void; /** Shared with the Stream Deck, where lamps can be tapped in. */ draft: OrderDraft; setDraft: (f: (d: OrderDraft) => OrderDraft) => void }) {
  const { qty, name } = draft;
  const setName = (name: string) => setDraft((d) => ({ ...d, name }));
  const picks = orderPicks(products, draft);
  const bump = (id: string, by: number) => setDraft((d) => bumpOrder(d, id, by));
  if (!products.length) return <p className="pb-4 text-muted">No products in this shop yet. Add some in the shop admin first.</p>;
  return (
    <div className="space-y-5 pb-2">
      {current && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-accent-soft p-3 text-sm">
          <span>
            Taking an order for <strong>{current.firstName}</strong>. Starting a new one clears it.
          </span>
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel it
          </Button>
        </div>
      )}
      <div>
        <p className="mb-2 text-sm font-semibold text-muted">1. What are they ordering?</p>
        <div className="grid max-h-[46dvh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
          {products.map((p) => {
            const n = qty[p.id] ?? 0;
            const soldOut = p.stock === 0 || (p.variants.length > 0 && p.variants.every((v) => v.stock === 0));
            return (
              <div key={p.id} className={cn("overflow-hidden rounded-2xl border bg-surface transition-colors", n ? "border-accent-line" : "border-line", soldOut && "opacity-35")}>
                <motion.button type="button" whileTap={{ scale: 0.95 }} disabled={soldOut} onClick={() => bump(p.id, 1)} className="flex w-full items-center gap-2 p-2 text-left">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.images[0] ? <img src={p.images[0]} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" /> : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-surface-strong font-display text-xl text-faint">{p.name.charAt(0)}</span>}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold">{p.name}</span>
                    <span className="text-xs text-muted">
                      {money(p.priceCents)}
                      {p.variants.length > 0 && ` · ${p.variants.length} colours`}
                    </span>
                  </span>
                </motion.button>
                <AnimatePresence>
                  {n > 0 && (
                    <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="flex items-center justify-between overflow-hidden border-t border-line px-2">
                      <button type="button" className="h-9 w-9 text-lg" onClick={() => bump(p.id, -1)} aria-label="One less">
                        −
                      </button>
                      <motion.span key={n} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="font-semibold tabular-nums">
                        {n}
                      </motion.span>
                      <button type="button" className="h-9 w-9 text-lg" onClick={() => bump(p.id, 1)} aria-label="One more">
                        +
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      </div>
      <Field label="2. Their first name">
        <input className={input} value={name} maxLength={40} autoComplete="off" autoCapitalize="words" onChange={(e) => setName(e.target.value)} placeholder="Sam" />
      </Field>
      <Button size="lg" className="w-full" disabled={!picks.length || !name.trim()} onClick={() => onStart(name.trim().split(/\s+/)[0], picks)}>
        {hasDisplay ? "Send the order form to the display" : "Turn around for them to fill in"}
      </Button>
      <p className="text-xs text-faint">They add their phone, email, colours, the day they need it (at least a week out) and any changes. Then you take payment by cash or e-Transfer.</p>
    </div>
  );
}

/** Pick an option (shade colour...) and fill in the personalisation. */
function ProductOptions({ product: p, onAdd }: { product: ShopProductDto; onAdd: (variantId: string | null, text: string, qty: number, choices: string[]) => void }) {
  const [choices, setChoices] = useState<string[]>(() => choiceIds(p));
  const [variant, setVariant] = useState<string | null>(needsVariant(p) ? (p.variants.find((v) => v.stock !== 0)?.id ?? null) : null);
  const [text, setText] = useState("");
  const [qty, setQty] = useState(1);
  const ok = (!needsVariant(p) || !!variant) && (!p.personalize || !!text.trim());
  return (
    <div className="space-y-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.images[0] && <img src={p.images[0]} alt="" className="aspect-[16/9] w-full rounded-2xl object-cover" />}
      {needsVariant(p) && (
        <div className="grid grid-cols-2 gap-2">
          {p.variants.map((v) => (
            <motion.button key={v.id} type="button" whileTap={{ scale: 0.95 }} disabled={v.stock === 0} onClick={() => setVariant(v.id)} className={cn("flex items-center gap-2 rounded-2xl border p-3 text-left text-sm disabled:opacity-35", variant === v.id ? "border-accent-line bg-accent-soft" : "border-line bg-surface")}>
              {v.hex && <span className="h-5 w-5 shrink-0 rounded-full border border-line" style={{ background: v.hex }} />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{v.name}</span>
                <span className="text-muted">
                  {money(dealPrice(p, unitPrice(p, v.id)))}
                  {v.stock != null && ` · ${v.stock} left`}
                </span>
              </span>
            </motion.button>
          ))}
        </div>
      )}
      <ChoiceSets sets={p.optionSets} value={choices} onChange={setChoices} />
      {p.personalize && (
        <Field label={p.personalize}>
          <input autoFocus className={input} value={text} maxLength={24} onChange={(e) => setText(e.target.value)} />
        </Field>
      )}
      <div className="flex items-center gap-3">
        <div className="flex items-center rounded-full border border-line">
          <button type="button" className="h-11 w-11 text-lg" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="One less">
            −
          </button>
          <span className="w-8 text-center tabular-nums">{qty}</span>
          <button type="button" className="h-11 w-11 text-lg" onClick={() => setQty(Math.min(20, qty + 1))} aria-label="One more">
            +
          </button>
        </div>
        <Button size="lg" className="flex-1" disabled={!ok} onClick={() => onAdd(variant, text.trim(), qty, choices)}>
          Add {money(dealPrice(p, unitPrice(p, variant, choices)) * qty)}
        </Button>
      </div>
    </div>
  );
}

/** "Custom keychain, $12", with a number pad feel for the price. */
type CustomDraft = { name: string; price: string; qty: number };
const NO_CUSTOM: CustomDraft = { name: "", price: "", qty: 1 };

function CustomForm({ draft, setDraft, onAdd }: { /** Shared with the Stream Deck, which types the price. */ draft: CustomDraft; setDraft: (f: (d: CustomDraft) => CustomDraft) => void; onAdd: (c: CustomLine) => void }) {
  const { name, price, qty } = draft;
  const setName = (name: string) => setDraft((d) => ({ ...d, name }));
  const setPrice = (price: string) => setDraft((d) => ({ ...d, price }));
  const setQty = (qty: number) => setDraft((d) => ({ ...d, qty }));
  const cents = dollars(price);
  const ok = name.trim().length > 0 && cents != null && !Number.isNaN(cents) && cents >= 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onAdd({ name: name.trim(), unitCents: cents!, quantity: qty });
      }}
      className="space-y-3"
    >
      <Field label="What is it?">
        <input autoFocus className={input} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Custom keychain" />
      </Field>
      <Field label="Price each">
        <input className={cn(input, "h-16 text-center font-display text-3xl font-bold")} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="$0.00" />
      </Field>
      <div className="flex flex-wrap gap-1.5">
        {[5, 10, 15, 20, 25, 30, 40, 50].map((d) => (
          <button key={d} type="button" onClick={() => setPrice(String(d))} className={cn("rounded-full border px-3 py-1 text-sm", cents === d * 100 ? "border-accent-line bg-accent text-accent-ink" : "border-line text-muted hover:text-fg")}>
            ${d}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-3 pt-1">
        <div className="flex items-center rounded-full border border-line">
          <button type="button" className="h-11 w-11 text-lg" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="One less">
            −
          </button>
          <span className="w-8 text-center tabular-nums">{qty}</span>
          <button type="button" className="h-11 w-11 text-lg" onClick={() => setQty(Math.min(99, qty + 1))} aria-label="One more">
            +
          </button>
        </div>
        <Button type="submit" size="lg" className="flex-1" disabled={!ok}>
          Add{ok ? ` ${money(cents! * qty)}` : ""}
        </Button>
      </div>
    </form>
  );
}

/** Coupons and gift cards. Gift cards need their PIN. */
type CodeDraft = { code: string; pin: string; field: "code" | "pin" };
const NO_CODE: CodeDraft = { code: "", pin: "", field: "code" };

/** The codes with one more added. A thank-you card's QR scanned with the barcode scanner types its whole link: keep just the code. */
function withCode(codes: string[], code: string, pin: string) {
  const typed = code.trim().match(/[?&]code=(\d{8,16})/)?.[1] ?? code.trim();
  return [...codes, pin.trim() ? `${typed}:${pin.trim()}` : typed];
}

function CodesForm({ codes, rejected, onChange, draft, setDraft }: { codes: string[]; rejected: { code: string; reason: string }[]; onChange: (c: string[]) => void; /** Shared with the Stream Deck's number pad. */ draft: CodeDraft; setDraft: (f: (d: CodeDraft) => CodeDraft) => void }) {
  const { code, pin } = draft;
  const setCode = (code: string) => setDraft((d) => ({ ...d, code }));
  const setPin = (pin: string) => setDraft((d) => ({ ...d, pin }));
  const shown = (c: string) => c.split(":")[0];
  const problem = (c: string) => rejected.find((r) => r.code.replace(/[\s-]/g, "").toUpperCase() === shown(c).replace(/[\s-]/g, "").toUpperCase())?.reason;
  return (
    <div className="space-y-4">
      {codes.length > 0 && (
        <ul className="space-y-2">
          {codes.map((c) => (
            <li key={c} className={cn("flex items-center justify-between gap-3 rounded-2xl p-3", problem(c) ? "bg-danger/10" : "bg-surface")}>
              <div>
                <p className="font-mono">{shown(c)}</p>
                {problem(c) && <p className="text-sm text-danger">{problem(c)}</p>}
              </div>
              <button type="button" className="text-sm text-muted hover:text-danger" onClick={() => onChange(codes.filter((x) => x !== c))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {codes.length < 4 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!code.trim()) return;
            onChange(withCode(codes, code, pin));
            setDraft(() => NO_CODE);
          }}
          className="space-y-3"
        >
          <Field label="Code or gift card number">
            <input autoFocus className={cn(input, "font-mono")} value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Field label="PIN (gift cards)">
            <input className={cn(input, "font-mono")} value={pin} onChange={(e) => setPin(e.target.value)} placeholder="CP#####" />
          </Field>
          <Button type="submit" className="w-full" disabled={!code.trim()}>
            Apply
          </Button>
        </form>
      )}
    </div>
  );
}

/** Things to put on the customer's screen. */
type SendTile = { id: string; icon: string; label: string; /** Two short lines for a Stream Deck key. */ deck: [string, string]; hint: string; popup: () => PosPopup; show: boolean };

/** What "Send to display" can put in front of the customer (the popup and the Stream Deck share these). */
function sendTiles(brand: PosBrand, links: RegisterLinks, source: string): SendTile[] {
  const tiles: SendTile[] = [
    { id: "email", icon: "✉️", label: "Receipt email", deck: ["Receipt", "email"], hint: "They type their email", popup: () => ({ id: popupId(), kind: "email" }), show: true },
    { id: "join", icon: "💌", label: "Join LightLab updates", deck: ["Join", "updates"], hint: "Name and email for news", popup: () => ({ id: popupId(), kind: "join", source }), show: brand === "lightlab" },
    { id: "account", icon: "⭐", label: "Join rewards", deck: ["Join", "rewards"], hint: "Makes their account", popup: () => ({ id: popupId(), kind: "account" }), show: true },
    { id: "instagram", icon: "📸", label: "Follow on Instagram", deck: ["Instagram", "QR code"], hint: "QR to @coastline.printz", popup: () => ({ id: popupId(), kind: "qr", title: "Follow along on Instagram", text: "New prints, behind the scenes and giveaways.", url: links.instagram }), show: brand === "coastline" },
    { id: "review", icon: "💬", label: "Leave a review", deck: ["Review", "QR code"], hint: "QR to Google reviews", popup: () => ({ id: popupId(), kind: "qr", title: "Enjoyed it? Leave a review", text: "It really helps a small local shop.", url: links.review ?? "" }), show: brand === "coastline" && !!links.review },
    { id: "shop", icon: "🛒", label: "Shop online", deck: ["Shop", "QR code"], hint: `QR to the ${brand === "lightlab" ? "LightLab" : "Coastline"} shop`, popup: () => ({ id: popupId(), kind: "qr", title: "Shop online any time", text: brand === "lightlab" ? "Every lamp, with shipping across Canada." : "Upload a file or shop ready-made prints.", url: `https://coastlineprints.ca${brand === "lightlab" ? "/lightlab" : "/shop"}` }), show: true },
    // Last, so the Stream Deck keys above keep their places.
    { id: "lookup", icon: "👤", label: "Check for an account", deck: ["Find", "account"], hint: "They type their phone number", popup: () => ({ id: popupId(), kind: "lookup" }), show: true },
  ];
  return tiles.filter((t) => t.show);
}

/** Which tile a popup on the display came from, if any. */
function tileShowing(tiles: SendTile[], popup: PosPopup | null) {
  if (!popup) return null;
  return tiles.find((t) => {
    const p = t.popup();
    return p.kind === popup.kind && (p.kind !== "qr" || (popup.kind === "qr" && p.title === popup.title));
  })?.id ?? null;
}

function SendPanel({ brand, popup, links, onSend, onClear, hasDisplay, source }: { brand: PosBrand; popup: PosPopup | null; links: RegisterLinks; onSend: (p: PosPopup) => void; onClear: () => void; hasDisplay: boolean; source: string }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const tiles = sendTiles(brand, links, source);
  return (
    <div className="space-y-5">
      {!hasDisplay && <p className="rounded-2xl bg-surface p-3 text-sm text-muted">No display paired: this iPad will turn to the customer. Hold the ⌂ button to come back.</p>}
      {popup && (
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-accent-soft p-3 text-sm">
          <span>
            Showing now: <strong>{popupLabel(popup)}</strong>
          </span>
          <Button size="sm" variant="secondary" onClick={onClear}>
            Take it down
          </Button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
            <motion.button key={t.label} type="button" whileTap={{ scale: 0.93 }} whileHover={{ y: -2 }} onClick={() => onSend(t.popup())} className="flex min-h-28 flex-col justify-between rounded-3xl border border-line bg-surface p-4 text-left hover:border-accent-line">
              <span className="text-2xl" aria-hidden>
                {t.icon}
              </span>
              <span>
                <span className="block font-semibold">{t.label}</span>
                <span className="text-xs text-faint">{t.hint}</span>
              </span>
            </motion.button>
          ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) onSend({ id: popupId(), kind: "message", title: title.trim(), text: text.trim() || undefined });
        }}
        className="space-y-2 rounded-3xl border border-line p-4"
      >
        <p className="font-semibold">A note</p>
        <input className={input} value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Your print will be ready Friday!" />
        <input className={input} value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="More details (optional)" />
        <Button type="submit" variant="secondary" className="w-full" disabled={!title.trim()}>
          Show it
        </Button>
      </form>
    </div>
  );
}

function popupLabel(p: PosPopup) {
  switch (p.kind) {
    case "email":
      return "Receipt email";
    case "account":
      return "Join rewards";
    case "join":
      return "Join LightLab updates";
    case "card-link":
      return "Scan to pay";
    case "etransfer":
      return "e-Transfer details";
    case "qr":
    case "message":
      return p.title;
  }
}

function LinkPanel({ link, paid, hasDisplay, onShow }: { link: PayLink | null; paid: boolean; hasDisplay: boolean; onShow: () => void }) {
  if (!link) {
    return (
      <div className="grid place-items-center py-8 text-muted">
        <motion.span className="h-10 w-10 rounded-full border-4 border-line border-t-accent-text" animate={{ rotate: 360 }} transition={{ duration: 0.9, repeat: Infinity, ease: "linear" }} />
        <p className="mt-3 text-sm">Making the Square link...</p>
      </div>
    );
  }
  return (
    <div className="space-y-3 text-center">
      <AnimatePresence mode="wait">
        {paid ? (
          <motion.div key="paid" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="py-4">
            <DrawnCheck className="mx-auto h-20 w-20 text-success" />
            <p className="mt-2 font-semibold">Paid! Ringing it up...</p>
          </motion.div>
        ) : (
          <motion.div key="qr" exit={{ opacity: 0 }}>
            <Qr value={link.url} className="mx-auto w-48" />
            <p className="mt-3 flex items-center justify-center gap-2 text-sm text-muted">
              <motion.span className="h-2 w-2 rounded-full bg-accent-text" animate={{ opacity: [1, 0.25, 1] }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }} />
              {hasDisplay ? "Showing on the display. Waiting for payment." : "Waiting for payment."}
            </p>
          </motion.div>
        )}
      </AnimatePresence>
      {!hasDisplay && !paid && (
        <Button variant="secondary" className="w-full" onClick={onShow}>
          Show the customer
        </Button>
      )}
      <p className="text-xs text-faint">Closing this cancels the link.</p>
    </div>
  );
}

/** Cash given, with quick amounts and the change to hand back. */
function CashTender({ totalCents, value, onChange }: { totalCents: number; value: string; onChange: (v: string) => void }) {
  const given = dollars(value);
  const change = given != null && !Number.isNaN(given) ? given - totalCents : null;
  const quick = [...new Set([totalCents, Math.ceil(totalCents / 500) * 500, Math.ceil(totalCents / 1000) * 1000, Math.ceil(totalCents / 2000) * 2000, Math.ceil(totalCents / 5000) * 5000, Math.ceil(totalCents / 10000) * 10000].filter((c) => c >= totalCents))].slice(0, 6);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {quick.map((c) => (
          <motion.button key={c} type="button" whileTap={{ scale: 0.92 }} onClick={() => onChange((c / 100).toFixed(2))} className={cn("rounded-2xl border py-3 font-semibold", given === c ? "border-accent-line bg-accent text-accent-ink" : "border-line bg-surface hover:border-line-strong")}>
            {c === totalCents ? "Exact" : money(c)}
          </motion.button>
        ))}
      </div>
      <input className={cn(input, "h-14 text-center text-2xl font-semibold")} inputMode="decimal" placeholder="Cash given" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Cash given" />
      <AnimatePresence>
        {change != null && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={cn("flex items-baseline justify-between rounded-2xl p-4", change < 0 ? "bg-danger/10 text-danger" : "bg-success/10")}>
            <span className="font-semibold">{change < 0 ? "Still owed" : "Change"}</span>
            <AnimatedMoney cents={Math.abs(change)} className="font-display text-3xl font-bold" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

type SlipChips = { on: Slip[]; set: (s: Slip[]) => void; claimOff: React.RefObject<boolean> };

function PayFooter({ opts, setOpts, hasEmail, isOrder, slips }: { opts: { handedOver: boolean; printTicket: boolean; emailCustomer: boolean }; setOpts: (o: { handedOver: boolean; printTicket: boolean; emailCustomer: boolean }) => void; hasEmail: boolean; isOrder: boolean; slips: SlipChips | null }) {
  const [, rerender] = useState(0);
  const chip = (on: boolean, label: string, flip: () => void, disabled = false) => (
    <button type="button" disabled={disabled} onClick={flip} className={cn("rounded-full border px-3 py-1.5 text-sm transition-colors disabled:opacity-35", on && !disabled ? "border-accent-line bg-accent-soft text-fg" : "border-line text-muted")}>
      {on && !disabled ? "✓ " : ""}
      {label}
    </button>
  );
  const slipChip = (s: Slip, label: string) => {
    if (!slips) return null;
    // An order's ticket is on unless switched off for this sale.
    const on = s === "claim" ? !slips.claimOff.current : slips.on.includes(s);
    return chip(on, label, () => {
      if (s === "claim") {
        slips.claimOff.current = on;
        rerender((n) => n + 1);
      } else slips.set(on ? slips.on.filter((x) => x !== s) : [...slips.on, s]);
    });
  };
  // Start order: the customer's order ticket and gift receipt only; the rest is decided by the order.
  if (isOrder) {
    return slips ? (
      <div className="flex flex-wrap gap-2">
        {slipChip("claim", "🎟 Order ticket")}
        {slipChip("gift", "🎁 Gift receipt")}
      </div>
    ) : null;
  }
  return (
    <div className="flex flex-wrap gap-2">
      {slipChip("receipt", "🧾 Receipt")}
      {slipChip("gift", "🎁 Gift receipt")}
      {chip(opts.handedOver, "They take it now", () => setOpts({ ...opts, handedOver: !opts.handedOver }))}
      {chip(opts.printTicket, slips ? "Shop ticket" : "Print ticket", () => setOpts({ ...opts, printTicket: !opts.printTicket }))}
      {chip(opts.emailCustomer, hasEmail ? "Email receipt" : "Email receipt (no email)", () => setOpts({ ...opts, emailCustomer: !opts.emailCustomer }), !hasEmail)}
    </div>
  );
}

function SaleDone({ done, staff, onNew, onShowThanks }: { done: Done; staff: boolean; onNew: () => void; onShowThanks: () => void }) {
  return (
    <div className="py-2 text-center">
      <DrawnCheck className="mx-auto h-20 w-20 text-success" />
      <p className="mt-3 font-display text-3xl font-bold">{done.screen.needBy ? "Order placed" : "Sale complete"}</p>
      {done.offline && <p className="mt-1 text-sm text-warning">No internet, so it&apos;s saved on this iPad. It&apos;s sent (with its receipts) as soon as you&apos;re back online.</p>}
      {done.screen.needBy && <p className="mt-1 text-sm text-muted">Ready by {formatPickup(done.screen.needBy, null, pickup)}. It&apos;s on the Orders board.</p>}
      <p className="mt-1 text-muted">
        {done.offline || staff ? (
          <span className="font-mono">{done.orderNumber}</span>
        ) : (
          <Link href={`/admin/orders/${done.orderId}`} className="font-mono text-accent-text hover:underline">
            {done.orderNumber}
          </Link>
        )}
        {done.emailed && " · receipt emailed"}
      </p>
      {done.changeCents != null && (
        <motion.p initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.3, type: "spring" }} className="mt-5 rounded-2xl bg-success/10 p-4 text-3xl font-bold">
          Change <span className="font-mono">{money(done.changeCents)}</span>
        </motion.p>
      )}
      <div className="mt-6 flex flex-col gap-2">
        <Button size="lg" onClick={onNew} autoFocus>
          New sale
        </Button>
        <Button variant="ghost" onClick={onShowThanks}>
          Show thank you on this screen
        </Button>
      </div>
    </div>
  );
}

/** One-iPad mode: the customer can't leave by accident; the cashier holds this for a second. */
function HoldToReturn({ onDone }: { onDone: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    setHolding(false);
    if (timer.current) clearTimeout(timer.current);
  };
  return (
    <button
      type="button"
      aria-label="Hold to go back to the register"
      onPointerDown={() => {
        setHolding(true);
        timer.current = setTimeout(() => {
          stop();
          onDone();
        }, 900);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      className="relative h-10 w-10 select-none overflow-hidden rounded-full border border-line text-faint"
    >
      <span className={cn("absolute inset-0 origin-bottom bg-accent-soft transition-transform ease-linear", holding ? "scale-y-100 duration-[900ms]" : "scale-y-0 duration-150")} />
      <span className="relative text-lg">⌂</span>
    </button>
  );
}

function Row({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div className={cn("flex justify-between gap-3", good ? "text-success" : "text-muted")}>
      <span>{label}</span>
      <span className="break-all text-right font-mono">{value}</span>
    </div>
  );
}

/**
 * The register's own price for a cart while offline: lamps at their listed
 * price and custom items as typed. Prints and codes need the site.
 */
function offlineQuote(cart: PosCartInput, products: ShopProductDto[]): PosQuote {
  const base = { fees: [], discounts: [], rejected: [], offline: true };
  if (cart.items?.length) return { ...base, ok: false, error: "No internet: prints need the site to price them.", lines: [], totalCents: 0 };
  if (cart.codes?.length) return { ...base, ok: false, error: "No internet: coupons and gift cards need the site. Remove them to sell offline.", lines: [], totalCents: 0 };
  const lines: PosLineView[] = [];
  for (const [i, l] of (cart.products ?? []).entries()) {
    const p = products.find((x) => x.id === l.productId);
    if (!p) return { ...base, ok: false, error: "No internet, and a product in the cart isn't on this register. Reload once you're back online.", lines: [], totalCents: 0 };
    // Today's deal, as the site would take it off.
    const unit = dealPrice(p, unitPrice(p, l.variantId ?? null, choiceIds(p, l.choices)));
    const qty = l.quantity ?? 1;
    lines.push({ key: `product-${i}`, kind: "product", name: p.name, detail: [optionLabel(p, l.variantId ?? null, l.choices), l.customText && `"${l.customText}"`].filter(Boolean).join(" · ") || undefined, quantity: qty, cents: unit * qty, image: photosFor(p, l.variantId ?? null).images[0] });
  }
  for (const [i, c] of (cart.custom ?? []).entries()) lines.push({ key: `custom-${i}`, kind: "custom", name: c.name, quantity: c.quantity ?? 1, cents: c.unitCents * (c.quantity ?? 1) });
  return { ...base, ok: true, lines, totalCents: lines.reduce((n, l) => n + (l.cents ?? 0), 0) };
}

/** Shows when the register is offline or has sales waiting to send, and any the site refused. */
function OfflineBanner({ offline, queue, onSend, onDrop, onRetry }: { offline: boolean; queue: QueuedSale[]; onSend: () => void; /** Missing in staff mode: only the owner removes a sale. */ onDrop?: (i: number) => void; onRetry: (i: number) => void }) {
  const waiting = queue.filter((q) => !q.error);
  const refused = queue.map((q, i) => ({ q, i })).filter(({ q }) => q.error);
  if (!offline && !queue.length) return null;
  return (
    <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className={cn("rounded-2xl border p-4", offline ? "border-warning/50 bg-warning/10" : "border-accent-line bg-accent-soft")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold">{offline ? "No internet. Keep selling!" : "Back online"}</p>
          <p className="text-sm text-muted">
            {offline ? "Lamps and custom items ring up as normal and are saved on this iPad. Cash, card reader and e-Transfer work; Scan to pay, prints and codes need the internet. Don't reload this page until you're back online. " : ""}
            {waiting.length ? `${waiting.length} sale${waiting.length === 1 ? "" : "s"} (${money(waiting.reduce((n, q) => n + q.totalCents, 0))}) waiting to send.` : offline ? "Nothing waiting yet." : "Everything's sent."}
          </p>
        </div>
        {waiting.length > 0 && (
          <Button variant="secondary" size="sm" onClick={onSend}>
            Send now
          </Button>
        )}
      </div>
      {refused.length > 0 && (
        <ul className="mt-3 space-y-2">
          {refused.map(({ q, i }) => (
            <li key={q.at} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-danger/10 p-3 text-sm">
              <span>
                <span className="font-semibold">{money(q.totalCents)}</span> · {q.label}
                <span className="block text-danger">{q.error}</span>
              </span>
              <span className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => onRetry(i)}>
                  Try again
                </Button>
                {onDrop && (
                  <Button variant="ghost" size="sm" onClick={() => confirm("Remove this sale from the iPad? Ring it up again by hand if it was real.") && onDrop(i)}>
                    Remove
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </motion.div>
  );
}
