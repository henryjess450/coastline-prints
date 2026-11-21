"use client";
import { ChoiceSets } from "@/components/shop/ChoiceSets";
import { COVER_FEE_QUESTION } from "@/components/checkout/CoverFee";
import { animate, AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/layout/Logo";
import { LightLabLogo } from "@/components/lightlab/LightLabLogo";
import { OneLineLamps } from "@/components/lightlab/hero/OneLineLamps";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { money } from "@/lib/format";
import { formatPickup } from "@/lib/pickup";
import { orderDetailsError, posOrderDetailsSchema, type DisplaySlides, type PosOrderDetails, type PosGreeting, type PosPopup, type PosReply, type PosScreen, LOOKUP_DIGITS } from "@/lib/pos/types";
import { pickup } from "@config/pickup";
import { POINTS_PER_DOLLAR } from "@config/rewards";

/** Points a sale earns: 2 per dollar, rounded down (same as the server's pointsFor). */
const pointsFor = (cents: number) => Math.floor((Math.max(0, cents) * POINTS_PER_DOLLAR) / 100);
import { AnimatedMoney, DrawnCheck, Qr, Thumb } from "./bits";
import { IdleSlides } from "./IdleSlides";

export type ReplyFn = (answer: { popupId: string; kind: PosReply["kind"]; email?: string; name?: string; order?: PosOrderDetails; phone?: string; prizeId?: string }) => Promise<string | null>;

/** "Saturday, November 7". */
const dayLabel = (date: string) => formatPickup(date, null, pickup) ?? date;

const PAY_HINT: Record<string, string> = {
  CARD: "Tap, insert or swipe on the card reader.",
  CASH: "Paying with cash.",
  ETRANSFER: "Paying by Interac e-Transfer.",
  LINK: "Paying on your phone.",
  OTHER: "Almost done.",
};

/**
 * What the customer sees, full screen on a tablet, always dark: a welcome
 * with a moving picture, the cart with photos as it's rung up, popups the
 * cashier sends (receipt email, join rewards, pay by QR, e-Transfer details,
 * links to scan, a note), and a thank you. LightLab or Coastline styling.
 */
export function CustomerScreen({ screen, onReply, corner, slides, quick }: { screen: PosScreen; onReply?: ReplyFn; corner?: React.ReactNode; /** Previews: the slideshow's content, instead of loading it. */ slides?: DisplaySlides; /** Admin preview: quick slides you can tap through. */ quick?: boolean }) {
  const lightlab = screen.brand === "lightlab";
  return (
    <MotionConfig reducedMotion="user">
      <div className={cn("safe-pad fixed inset-0 z-[200] flex flex-col overflow-hidden bg-bg text-fg", lightlab && "lightlab-theme")}>
        <header className="relative z-10 flex items-center justify-between px-8 pt-6">
          {lightlab ? <LightLabLogo className="h-12" /> : <Logo />}
          {corner}
        </header>
        <AnimatePresence mode="wait">
          <motion.main
            key={`${screen.stage}-${screen.brand}-${screen.stage === "idle" && screen.greeting ? "hello" : ""}`}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
            className="relative flex min-h-0 flex-1 flex-col px-8 pb-8 pt-4"
          >
            {screen.stage === "idle" ? screen.greeting ? <WelcomeBack greeting={screen.greeting} lightlab={lightlab} /> : lightlab ? <IdleSlides slides={slides} quick={quick} /> : <Welcome lightlab={lightlab} /> : screen.stage === "done" ? <Thanks screen={screen} lightlab={lightlab} /> : <Cart screen={screen} lightlab={lightlab} />}
          </motion.main>
        </AnimatePresence>
        <PopupLayer popup={screen.popup ?? null} onReply={onReply} />
      </div>
    </MotionConfig>
  );
}

function Welcome({ lightlab }: { lightlab: boolean }) {
  if (lightlab) {
    return (
      <div className="m-auto flex w-full max-w-4xl flex-col items-center gap-6 md:flex-row md:gap-12">
        <div className="h-[42vh] w-full max-w-sm">
          <OneLineLamps />
        </div>
        <div className="text-center md:text-left">
          <p className="font-display text-6xl font-bold tracking-tight">Hi there!</p>
          <p className="ll-accent mt-4 text-4xl">Ready to Check out?</p>
        </div>
      </div>
    );
  }
  return (
    <>
      <div className="m-auto text-center">
        <motion.p initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 18 }} className="font-display text-6xl font-bold tracking-tight">
          Hi there!
        </motion.p>
        <p className="mt-4 text-2xl text-muted">Your items will show up here as they&apos;re rung up.</p>
      </div>
      <Waves />
    </>
  );
}

/** Found before anything's rung up: a big hello instead of the slideshow. */
function WelcomeBack({ greeting, lightlab }: { greeting: PosGreeting; lightlab: boolean }) {
  return (
    <>
      <div className="m-auto">
        <Hello greeting={greeting} lightlab={lightlab} big />
        <p className="mt-6 text-center text-2xl text-muted">Your items will show up here as they&apos;re rung up.</p>
      </div>
      {!lightlab && <Waves />}
    </>
  );
}

/** Coastline's sea along the bottom: two bands sliding by exactly one wave each loop, so they never jump. */
function Waves() {
  const band = (y: number, amp: number) => {
    let d = `M0 ${y}`;
    for (let x = 0; x < 2400; x += 200) d += ` q50 ${-amp} 100 0 t100 0`;
    return `${d} V200 H0 Z`;
  };
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 overflow-hidden" aria-hidden>
      {[
        { y: 60, amp: 16, fill: "#86bbea", seconds: 16, opacity: 0.22 },
        { y: 100, amp: 20, fill: "#0e4471", seconds: 10 },
      ].map((w) => (
        <motion.svg key={w.y} viewBox="0 0 2400 200" preserveAspectRatio="none" className="absolute bottom-0 left-0 h-full w-[200%]" style={{ opacity: w.opacity ?? 1 }} animate={{ x: ["0%", "-8.3333%"] }} transition={{ duration: w.seconds, ease: "linear", repeat: Infinity }}>
          <path d={band(w.y, w.amp)} fill={w.fill} />
        </motion.svg>
      ))}
    </div>
  );
}

function Cart({ screen, lightlab }: { screen: PosScreen; lightlab: boolean }) {
  const lines = screen.lines ?? [];
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  const change = screen.payment === "CASH" && screen.tenderedCents != null ? screen.tenderedCents - (screen.totalCents ?? 0) : null;
  const saved = (screen.discounts ?? []).reduce((s, d) => s + d.cents, 0);
  const earns = screen.greeting ? pointsFor(screen.totalCents ?? 0) : 0;
  // The line just added (or bumped up) glows for a moment and the list scrolls to it, so it's easy to follow along.
  const [newest, setNewest] = useState<string | null>(null);
  const seen = useRef<Map<string, number> | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const lineSig = lines.map((l) => `${l.key}:${l.quantity}`).join("|");
  useEffect(() => {
    const now = new Map(lineSig ? lineSig.split("|").map((x) => { const i = x.lastIndexOf(":"); return [x.slice(0, i), Number(x.slice(i + 1))] as const; }) : []);
    const before = seen.current;
    seen.current = now;
    if (!before) return;
    const changed = [...now].filter(([k, q]) => before.get(k) !== q && (before.get(k) ?? 0) < q).map(([k]) => k).at(-1);
    if (!changed) return;
    setNewest(changed);
    // Scroll the list itself (not the page) so the line sits fully in view; again once its slide-in animation settles.
    const follow = () => {
      const list = listRef.current;
      const li = list?.querySelector<HTMLElement>(`[data-key="${CSS.escape(changed)}"]`);
      if (!list || !li) return;
      const top = li.offsetTop - 8;
      const bottom = li.offsetTop + li.offsetHeight - list.clientHeight + 8;
      const to = list.scrollTop > top ? top : list.scrollTop < bottom ? bottom : null;
      // Our own glide: native smooth scrolling is skipped by some browsers and settings.
      if (to != null && Math.abs(to - list.scrollTop) > 1) {
        glide?.stop();
        glide = animate(list.scrollTop, to, { duration: 0.45, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => (list.scrollTop = v) });
      }
    };
    let glide: ReturnType<typeof animate> | null = null;
    const first = setTimeout(follow, 30);
    const again = setTimeout(follow, 480);
    const t = setTimeout(() => setNewest(null), 1800);
    return () => (glide?.stop(), clearTimeout(first), clearTimeout(again), clearTimeout(t));
  }, [lineSig]);

  return (
    <div className="grid min-h-0 flex-1 gap-8 lg:grid-cols-[1fr_minmax(380px,0.75fr)]">
      <section className="flex min-h-0 flex-col">
        {screen.greeting ? (
          <Hello greeting={screen.greeting} lightlab={lightlab} />
        ) : (
          <h2 className="font-display text-4xl font-bold tracking-tight">{screen.orderFor ? `Order for ${screen.orderFor}` : "Your order"}</h2>
        )}
        <p className="mt-1 text-xl text-muted">
          <AnimatedCountText n={count} /> item{count === 1 ? "" : "s"}
        </p>
        <ul ref={listRef} className="relative mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain pr-1 pb-2">
          <AnimatePresence initial={false}>
            {lines.map((l) => (
              <motion.li
                key={l.key}
                data-key={l.key}
                layout
                initial={{ opacity: 0, x: 40, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={{ opacity: 0, x: -30, height: 0, marginTop: 0 }}
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className={cn("flex items-center gap-5 rounded-3xl border-2 bg-surface p-4 transition-colors duration-700", newest === l.key ? "border-accent-line bg-accent-soft" : "border-transparent")}
              >
                <motion.span initial={{ scale: 0.5, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 500, damping: 18, delay: 0.05 }}>
                  <Thumb line={l} size="xl" />
                </motion.span>
                <div className="min-w-0 flex-1">
                  <p className="text-3xl font-semibold leading-tight">{l.name}</p>
                  {l.detail && <p className={cn("mt-1 text-muted", l.key === "card-fee" ? "text-lg" : "text-xl")}>{l.detail}</p>}
                  {l.quantity > 1 && l.cents != null && <p className="mt-1 text-lg text-faint">{money(Math.round(l.cents / l.quantity))} each</p>}
                </div>
                <motion.span key={l.quantity} initial={{ scale: 1.5 }} animate={{ scale: 1 }} className="rounded-full bg-surface-strong px-4 py-1.5 text-2xl font-semibold tabular-nums">
                  ×{l.quantity}
                </motion.span>
                <span className="w-36 shrink-0 text-right font-display text-3xl font-bold tabular-nums">{l.cents == null ? "" : money(l.cents)}</span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </section>

      <section className="flex flex-col gap-5 rounded-[32px] border border-line bg-surface p-7">
        <p className={cn("mb-auto", lightlab ? "ll-accent text-4xl" : "font-display text-3xl font-semibold")}>{lightlab ? "thanks for shopping local" : "Thanks for shopping local!"}</p>
        <dl className="space-y-2 text-2xl">
          {screen.fees?.map((f) => <Line key={f.label} label={f.label} value={money(f.cents)} />)}
          {screen.discounts?.map((d) => <Line key={d.label} label={d.label} value={`−${money(d.cents)}`} good />)}
        </dl>
        <AnimatePresence>
          {saved > 0 && (
            <motion.p initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 300, damping: 18 }} className="self-start rounded-full bg-success/15 px-5 py-2 text-xl font-semibold text-success">
              You&apos;re saving {money(saved)}
            </motion.p>
          )}
        </AnimatePresence>
        <div className="flex items-baseline justify-between gap-4 border-t border-line pt-5">
          <span className="text-3xl font-semibold">Total</span>
          <AnimatedMoney cents={screen.totalCents ?? 0} className="font-display text-7xl font-bold" />
        </div>
        <AnimatePresence>
          {earns > 0 && (
            <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-3 rounded-2xl bg-accent-soft p-4 text-xl">
              <Star />
              <span>
                You&apos;ll earn <span className="font-semibold tabular-nums">{earns} points</span> today
              </span>
            </motion.p>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {screen.payment && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden rounded-2xl bg-accent-soft p-5 text-2xl">
              <p>{PAY_HINT[screen.payment]}</p>
              {change != null && change >= 0 && (
                <p className="mt-2 text-xl text-muted">
                  Cash {money(screen.tenderedCents!)} · Change <span className="text-2xl font-semibold text-fg">{money(change)}</span>
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        {screen.needBy && (
          <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl bg-surface-strong p-5 text-xl">
            Ready for pickup by <span className="font-semibold">{dayLabel(screen.needBy)}</span>
          </motion.p>
        )}
        {screen.email && <p className="text-lg text-muted">Receipt goes to {screen.email}</p>}
      </section>
    </div>
  );
}

/** "Hi Sam!" with their points, for a customer with an account. */
function Hello({ greeting, lightlab, big }: { greeting: PosGreeting; lightlab: boolean; big?: boolean }) {
  const hi = greeting.isNew ? `Welcome${greeting.name ? `, ${greeting.name}` : ""}!` : `Hi${greeting.name ? ` ${greeting.name}` : ""}, welcome back!`;
  return (
    <div className={big ? "text-center" : undefined}>
      <motion.h2 initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 260, damping: 20 }} className={cn("font-display font-bold tracking-tight", big ? "text-7xl" : "text-5xl")}>
        {hi}
        <motion.span className="ml-3 inline-block origin-[70%_70%]" animate={{ rotate: [0, 16, -8, 16, 0] }} transition={{ duration: 1.4, delay: 0.4, ease: "easeInOut" }} aria-hidden>
          👋
        </motion.span>
      </motion.h2>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className={cn("mt-3 text-muted", big ? "text-3xl" : "text-2xl", lightlab && "ll-accent")}>
        {greeting.isNew ? "You're in! Points start with today's order." : (
          <>
            You have <span className="font-semibold text-fg tabular-nums">{greeting.points}</span> point{greeting.points === 1 ? "" : "s"}
          </>
        )}
      </motion.p>
    </div>
  );
}

function Star({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <motion.svg viewBox="0 0 24 24" className={cn(className, "shrink-0 text-accent-text")} initial={{ rotate: -30, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: "spring", stiffness: 300, damping: 12 }} aria-hidden>
      <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" fill="currentColor" />
    </motion.svg>
  );
}

function Thanks({ screen, lightlab }: { screen: PosScreen; lightlab: boolean }) {
  return (
    <div className="relative m-auto text-center">
      {/* Rings that ripple out once. */}
      {[0, 0.25, 0.5].map((d) => (
        <motion.span key={d} className="absolute left-1/2 top-12 -ml-12 -mt-12 h-24 w-24 rounded-full border-2 border-accent-line" initial={{ scale: 0.6, opacity: 0.8 }} animate={{ scale: 3.2, opacity: 0 }} transition={{ duration: 1.6, delay: d, ease: "easeOut" }} aria-hidden />
      ))}
      <motion.div initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 14 }} className="relative mx-auto h-24 w-24 text-accent-text">
        <DrawnCheck className="h-full w-full" />
      </motion.div>
      <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="mt-6 font-display text-6xl font-bold tracking-tight">
        {screen.orderFor ? `Thank you, ${screen.orderFor}!` : screen.greeting?.name ? `Thank you, ${screen.greeting.name}!` : "Thank you!"}
      </motion.p>
      {screen.needBy && (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="mt-4 text-2xl">
          We&apos;ll have it ready by <span className="font-semibold">{dayLabel(screen.needBy)}</span>.
          <span className="mt-1 block text-lg text-muted">Check your email to sign in and follow your order.</span>
        </motion.p>
      )}
      {screen.greeting && pointsFor(screen.totalCents ?? 0) > 0 && (
        <motion.p initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.75, type: "spring", stiffness: 260, damping: 16 }} className="mx-auto mt-5 flex w-fit items-center gap-3 rounded-full bg-accent-soft px-6 py-3 text-2xl">
          <Star />
          {screen.needBy ? `${pointsFor(screen.totalCents ?? 0)} points on the way, added at pickup` : `+${pointsFor(screen.totalCents ?? 0)} points added`}
        </motion.p>
      )}
      {lightlab && (
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }} className="ll-accent mt-3 text-4xl">
          enjoy the glow
        </motion.p>
      )}
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9 }} className="mt-5 text-xl text-muted">
        Order <span className="font-mono text-fg">{screen.orderNumber}</span>
        {screen.emailed ? ` · receipt sent to ${screen.email ?? "your email"}` : ""}
      </motion.p>
    </div>
  );
}

/** The cashier's popup, over everything. */
function PopupLayer({ popup, onReply }: { popup: PosPopup | null; onReply?: ReplyFn }) {
  return (
    <AnimatePresence>
      {popup && (
        <motion.div key={popup.id} className="fixed inset-0 z-[250] grid place-items-center p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/70 backdrop-blur-md" aria-hidden />
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 30, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 320, damping: 26 }}
            className={cn("relative w-full rounded-[32px] border border-line bg-elev p-8 shadow-2xl", popup.kind === "order" ? "max-h-[94dvh] max-w-3xl overflow-y-auto" : popup.kind === "lookup" || popup.kind === "redeem" ? "max-h-[94dvh] max-w-4xl overflow-y-auto" : "max-w-xl")}
          >
            <PopupBody popup={popup} onReply={onReply} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function PopupBody({ popup, onReply }: { popup: PosPopup; onReply?: ReplyFn }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send(kind: PosReply["kind"], fields: { email?: string; name?: string; order?: PosOrderDetails; phone?: string; prizeId?: string } = {}) {
    if (!onReply) return;
    setBusy(true);
    setError(await onReply({ popupId: popup.id, kind, ...fields }));
    setBusy(false);
  }
  const done = (
    <Button size="lg" className="mt-6 w-full" disabled={busy} onClick={() => send("dismiss")}>
      Done
    </Button>
  );

  switch (popup.kind) {
    case "email":
      return <EmailForm busy={busy} error={error} title="Want your receipt by email?" note="Only for your receipt and order updates." submit="Send it to me" onSubmit={(email) => send("email", { email })} onSkip={() => send("dismiss")} />;
    case "account":
      return (
        <EmailForm
          busy={busy}
          error={error}
          withName
          title="Join Coastline Rewards"
          note={`Earn ${POINTS_PER_DOLLAR} points for every $1, today included. We'll email you a link to sign in. No password needed.`}
          submit="Join"
          onSubmit={(email, name) => send("account", { email, name })}
          onSkip={() => send("dismiss")}
        />
      );
    case "lookup":
      return <PhoneLookup busy={busy} error={error} onFind={(phone) => send("lookup", { phone })} onSkip={() => send("dismiss")} />;
    case "redeem":
      return <Redeem popup={popup} busy={busy} error={error} onPick={(prizeId) => send("redeem", { prizeId })} onSkip={() => send("dismiss")} />;
    case "join":
      return (
        <EmailForm
          busy={busy}
          error={error}
          withName
          title="Join LightLab updates"
          note="New lamps, market dates and the odd treat, by email. No spam, and you can unsubscribe any time."
          submit="Join"
          onSubmit={(email, name) => send("join", { email, name })}
          onSkip={() => send("dismiss")}
        />
      );
    case "fee-ask":
      return (
        <div className="text-center">
          <p className="font-display text-3xl font-bold leading-tight">{COVER_FEE_QUESTION}</p>
          <p className="mt-3 text-lg text-muted">{popup.why} It&apos;s up to you.</p>
          <div className="mt-8 grid grid-cols-2 gap-3">
            <Button size="lg" disabled={busy} onClick={() => send("fee-yes")}>
              Yes, add {money(popup.feeCents)}
            </Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={() => send("fee-no")}>
              No thanks
            </Button>
          </div>
          {error && <p className="mt-4 text-danger">{error}</p>}
        </div>
      );
    case "card-link":
      return (
        <div className="text-center">
          <AnimatePresence mode="wait">
            {popup.paid ? (
              <motion.div key="paid" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="py-6">
                <DrawnCheck className="mx-auto h-28 w-28 text-success" />
                <p className="mt-4 font-display text-4xl font-bold">Paid!</p>
                <p className="mt-2 text-lg text-muted">{money(popup.amountCents)} received. Thank you!</p>
              </motion.div>
            ) : (
              <motion.div key="scan" exit={{ scale: 0.9, opacity: 0 }}>
                <p className="font-display text-3xl font-bold">Scan to pay {money(popup.amountCents)}</p>
                <p className="mt-2 text-lg text-muted">Card, Apple Pay or Google Pay, on your phone</p>
                <div className="relative mx-auto mt-6 w-72 overflow-hidden rounded-[24px] border-2 border-[#86bbea] bg-white p-2">
                  <Qr value={popup.url} className="w-full" />
                  {/* A scanner line gliding down and back, eased at both ends so it never snaps. */}
                  <motion.span className="absolute inset-x-3 h-1 rounded-full bg-[#86bbea] opacity-80" initial={{ top: "6%" }} animate={{ top: "92%" }} transition={{ duration: 1.8, ease: "easeInOut", repeat: Infinity, repeatType: "mirror" }} aria-hidden />
                </div>
                <p className="mt-5 flex items-center justify-center gap-2 text-muted">
                  <motion.span className="h-2.5 w-2.5 rounded-full bg-accent-text" animate={{ opacity: [1, 0.25, 1] }} transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }} />
                  Waiting for payment
                </p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      );
    case "etransfer":
      return (
        <div>
          <p className="font-display text-3xl font-bold">Send an Interac e-Transfer</p>
          <p className="mt-1 text-lg text-muted">From your banking app, then show us the confirmation.</p>
          <dl className="mt-6 space-y-3">
            <Detail label="Send to" value={popup.sendTo} big />
            <Detail label="Amount" value={money(popup.amountCents)} big />
            <Detail label="Message" value={popup.message} mono />
          </dl>
        </div>
      );
    case "qr":
      return (
        <div className="text-center">
          <p className="font-display text-3xl font-bold">{popup.title}</p>
          {popup.text && <p className="mt-2 text-lg text-muted">{popup.text}</p>}
          <motion.div initial={{ rotate: -4, scale: 0.9 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: "spring", stiffness: 260, damping: 16 }} className="mx-auto mt-6 w-64">
            <Qr value={popup.url} className="w-full" />
          </motion.div>
          <p className="mt-3 text-faint">Point your phone&apos;s camera at the code</p>
          {done}
        </div>
      );
    case "order":
      return <OrderForm popup={popup} busy={busy} error={error} onSubmit={(order) => send("order", { order })} onCancel={() => send("dismiss")} />;
    case "message":
      return (
        <div className="text-center">
          <p className="font-display text-4xl font-bold">{popup.title}</p>
          {popup.text && <p className="mt-3 whitespace-pre-wrap text-xl text-muted">{popup.text}</p>}
          {done}
        </div>
      );
  }
}

/**
 * "You have 640 points": the rewards they can afford as big buttons (dollars
 * off today's order), or save them. Ones worth more than today's total are
 * greyed out so nobody loses the leftover.
 */
function Redeem({ popup, busy, error, onPick, onSkip }: { popup: Extract<PosPopup, { kind: "redeem" }>; busy: boolean; error: string | null; onPick: (prizeId: string) => void; onSkip: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div className="text-center">
      <motion.div initial={{ scale: 0.6, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 260, damping: 14 }} className="mx-auto w-fit">
        <Star className="h-16 w-16" />
      </motion.div>
      <p className="mt-3 font-display text-5xl font-bold leading-tight">{popup.name ? `${popup.name}, you have` : "You have"} <span className="text-accent-text tabular-nums">{popup.points}</span> points!</p>
      <p className="mt-3 text-2xl text-muted">Want to use some on today&apos;s order?</p>
      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        {popup.prizes.map((p, i) => {
          const tooBig = popup.totalCents > 0 && p.valueCents > popup.totalCents;
          const on = picked === p.id;
          return (
            <motion.button
              key={p.id}
              type="button"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.07 }}
              whileTap={{ scale: 0.95 }}
              disabled={busy || tooBig}
              onClick={() => setPicked(on ? null : p.id)}
              className={cn("flex min-h-24 items-center justify-between gap-4 rounded-3xl border-2 px-6 py-4 text-left transition-colors disabled:opacity-40", on ? "border-accent-line bg-accent-soft" : "border-line bg-surface")}
            >
              <span>
                <span className="block font-display text-4xl font-bold">{p.title}</span>
                <span className="block text-lg text-muted">{tooBig ? "More than today's total" : `Leaves ${popup.points - p.points} points`}</span>
              </span>
              <span className="shrink-0 rounded-full bg-surface-strong px-4 py-2 text-xl font-semibold tabular-nums">{p.points} pts</span>
            </motion.button>
          );
        })}
      </div>
      <AnimatePresence>{error && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-4 text-xl text-danger">{error}</motion.p>}</AnimatePresence>
      <div className="mt-7 grid gap-3 sm:grid-cols-2">
        <Button size="lg" className="h-16 text-xl" disabled={busy || !picked} onClick={() => picked && onPick(picked)}>
          {busy ? "One sec..." : picked ? `Use ${popup.prizes.find((p) => p.id === picked)?.title}` : "Pick one above"}
        </Button>
        <Button size="lg" variant="secondary" className="h-16 text-xl" disabled={busy} onClick={onSkip}>
          Save my points
        </Button>
      </div>
    </div>
  );
}

/** "(250) 555-0101" as it's typed. */
function phoneLabel(d: string) {
  if (d.length > 10) return `+${d.slice(0, d.length - 10)} (${d.slice(-10, -7)}) ${d.slice(-7, -4)}-${d.slice(-4)}`;
  if (d.length <= 3) return d;
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/**
 * "Shopped with us before?": their phone number on a big number pad of our
 * own (no iPad keyboard popping up), Find, or Not interested.
 */
function PhoneLookup({ busy, error, onFind, onSkip }: { busy: boolean; error: string | null; onFind: (phone: string) => void; onSkip: () => void }) {
  const [digits, setDigits] = useState("");
  const ready = digits.length >= LOOKUP_DIGITS.min;
  const press = (k: string) => setDigits((d) => (k === "back" ? d.slice(0, -1) : d.length >= LOOKUP_DIGITS.max ? d : d + k));
  // A hardware keyboard works too (handy when testing on a laptop).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const keyCls = "grid h-[4.5rem] place-items-center rounded-3xl bg-surface text-4xl font-semibold tabular-nums transition-colors active:bg-surface-strong disabled:opacity-40";
  return (
    <div className="grid items-center gap-8 md:grid-cols-[1fr_minmax(0,22rem)]">
      <div className="text-center md:text-left">
        <p className="font-display text-5xl font-bold leading-tight">Shopped with us before?</p>
        <p className="mt-3 text-2xl text-muted">Type your phone number to find your account and points.</p>
        <div className="mt-6 flex h-20 items-center justify-center rounded-full border-2 border-line bg-bg px-6">
          <motion.span key={digits.length} initial={{ opacity: 0.4, y: 4 }} animate={{ opacity: 1, y: 0 }} className={cn("font-mono text-4xl tabular-nums tracking-wide", !digits && "text-faint")}>
            {digits ? phoneLabel(digits) : "(___) ___-____"}
          </motion.span>
        </div>
        <AnimatePresence>
          {error && (
            <motion.p key={error} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 0] }} className="mt-3 text-xl text-danger" role="alert">
              {error}
            </motion.p>
          )}
        </AnimatePresence>
        <div className="mt-6 grid gap-3">
          <Button size="lg" className="h-16 text-xl" disabled={busy || !ready} onClick={() => onFind(digits)}>
            {busy ? "Looking..." : "Find my account"}
          </Button>
          <Button size="lg" className="h-16 text-xl" variant="secondary" disabled={busy} onClick={onSkip}>
            Not interested
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => (
          <motion.button key={k} type="button" whileTap={{ scale: 0.92 }} disabled={busy} onClick={() => press(k)} className={keyCls}>
            {k}
          </motion.button>
        ))}
        <motion.button type="button" whileTap={{ scale: 0.92 }} disabled={busy || !digits} onClick={() => setDigits("")} className={cn(keyCls, "text-xl text-muted")}>
          Clear
        </motion.button>
        <motion.button type="button" whileTap={{ scale: 0.92 }} disabled={busy} onClick={() => press("0")} className={keyCls}>
          0
        </motion.button>
        <motion.button type="button" whileTap={{ scale: 0.92 }} disabled={busy || !digits} onClick={() => press("back")} className={keyCls} aria-label="Delete">
          ⌫
        </motion.button>
      </div>
    </div>
  );
}

function EmailForm({ title, note, submit, withName, busy, error, onSubmit, onSkip }: { title: string; note: string; submit: string; withName?: boolean; busy: boolean; error: string | null; onSubmit: (email: string, name: string) => void; onSkip: () => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const field = "h-16 w-full rounded-full border-2 border-line bg-bg px-6 text-xl outline-none transition-colors focus:border-accent-line";
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(email.trim(), name.trim());
      }}
      className="space-y-4"
    >
      <p className="font-display text-3xl font-bold">{title}</p>
      {withName && <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your first name" autoComplete="given-name" maxLength={100} aria-label="Your name" />}
      <input className={field} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Your email" />
      <AnimatePresence>{error && <motion.p initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 0] }} className="text-lg text-danger">{error}</motion.p>}</AnimatePresence>
      <div className="flex gap-3">
        <Button type="submit" size="lg" className="flex-1" disabled={busy || !email.trim()}>
          {busy ? "One sec..." : submit}
        </Button>
        <Button variant="ghost" size="lg" disabled={busy} onClick={onSkip}>
          No thanks
        </Button>
      </div>
      <p className="text-faint">{note}</p>
    </form>
  );
}

/**
 * Start order: "Order for Sam". They add a phone and email, choose each
 * item's colour (and personalisation), the day they need it, and anything
 * they'd like changed. Checked here first, then again on the server.
 */
function OrderForm({ popup, busy, error, onSubmit, onCancel }: { popup: Extract<PosPopup, { kind: "order" }>; busy: boolean; error: string | null; onSubmit: (order: PosOrderDetails) => void; onCancel: () => void }) {
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [needBy, setNeedBy] = useState("");
  const [notes, setNotes] = useState("");
  const [picks, setPicks] = useState<Record<string, { variantId: string | null; customText: string; choices: string[] }>>(() => Object.fromEntries(popup.items.map((i) => [i.key, { variantId: i.colours.length === 1 ? i.colours[0].id : null, customText: "", choices: (i.optionSets ?? []).flatMap((s) => (s.choices[0] ? [s.choices[0].id] : [])) }])));
  const [problem, setProblem] = useState<string | null>(null);
  const field = "h-16 w-full rounded-full border-2 border-line bg-bg px-6 text-xl outline-none transition-colors focus:border-accent-line";
  const pick = (key: string, patch: Partial<{ variantId: string | null; customText: string; choices: string[] }>) => setPicks((p) => ({ ...p, [key]: { ...p[key], ...patch } }));
  const quick = [7, 14, 21].map((n) => {
    const [y, m, d] = popup.minDate.split("-").map(Number);
    const date = new Date(Date.UTC(y, m - 1, d + n - 7)).toISOString().slice(0, 10);
    return { date, label: n === 7 ? "In a week" : `In ${n / 7} weeks` };
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = posOrderDetailsSchema.safeParse({ phone, email, needBy, notes, lines: popup.items.map((i) => ({ key: i.key, ...picks[i.key] })) });
    if (!parsed.success) return setProblem(parsed.error.issues[0]?.message ?? "Check your details.");
    const wrong = orderDetailsError(popup, parsed.data);
    if (wrong) return setProblem(wrong);
    setProblem(null);
    onSubmit(parsed.data);
  }

  const shown = problem ?? error;
  return (
    <form onSubmit={submit} className="space-y-7">
      <div>
        <p className="text-sm font-semibold uppercase tracking-[0.14em] text-faint">New order</p>
        <h2 className="mt-1 font-display text-5xl font-bold tracking-tight">
          Order for{" "}
          {Array.from(popup.firstName).map((ch, i) => (
            <motion.span key={i} className="inline-block text-accent-text" initial={{ opacity: 0, y: 14, rotate: -6 }} animate={{ opacity: 1, y: 0, rotate: 0 }} transition={{ delay: 0.15 + i * 0.04, type: "spring", stiffness: 420, damping: 20 }}>
              {ch === " " ? "\u00a0" : ch}
            </motion.span>
          ))}
        </h2>
      </div>

      <section className="space-y-3">
        <FormLabel n={1}>How do we reach you?</FormLabel>
        <input className={field} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Phone number" aria-label="Phone number" maxLength={30} />
        <input className={field} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" autoCorrect="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" aria-label="Email" maxLength={200} />
        <p className="px-2 text-faint">We&apos;ll make you an account with this email so you can follow your order. No password needed.</p>
      </section>

      <section className="space-y-3">
        <FormLabel n={2}>Choose your colours</FormLabel>
        {popup.items.map((item, idx) => (
          <motion.div key={item.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + idx * 0.06 }} className="rounded-3xl bg-surface p-4">
            <div className="flex items-center gap-4">
              <Thumb line={{ kind: "product", image: item.image, name: item.name }} size="lg" />
              <p className="min-w-0 flex-1 truncate text-xl font-medium">{item.name}</p>
              <span className="rounded-full bg-surface-strong px-3 py-1 font-mono text-lg">×{item.quantity}</span>
            </div>
            {item.colours.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {item.colours.map((c) => {
                  const on = picks[item.key]?.variantId === c.id;
                  return (
                    <motion.button key={c.id} type="button" whileTap={{ scale: 0.92 }} animate={on ? { scale: [1, 1.08, 1] } : { scale: 1 }} transition={{ duration: 0.25 }} onClick={() => pick(item.key, { variantId: c.id })} className={cn("flex min-h-14 items-center gap-2 rounded-full border-2 px-5 text-lg transition-colors", on ? "border-accent-line bg-accent-soft font-semibold" : "border-line bg-bg")}>
                      {c.hex && <span className="h-6 w-6 shrink-0 rounded-full border border-line" style={{ background: c.hex }} />}
                      {c.name}
                    </motion.button>
                  );
                })}
              </div>
            )}
            <ChoiceSets sets={item.optionSets ?? []} value={picks[item.key]?.choices ?? []} onChange={(choices) => pick(item.key, { choices })} size="lg" className="mt-4" />
            {item.personalize && <input className={cn(field, "mt-3")} value={picks[item.key]?.customText ?? ""} onChange={(e) => pick(item.key, { customText: e.target.value })} placeholder={item.personalize} aria-label={item.personalize} maxLength={24} />}
          </motion.div>
        ))}
      </section>

      <section className="space-y-3">
        <FormLabel n={3}>When do you need it by?</FormLabel>
        <div className="flex flex-wrap gap-2">
          {quick.map((q) => (
            <motion.button key={q.date} type="button" whileTap={{ scale: 0.92 }} onClick={() => setNeedBy(q.date)} className={cn("min-h-14 rounded-full border-2 px-5 text-lg transition-colors", needBy === q.date ? "border-accent-line bg-accent-soft font-semibold" : "border-line bg-bg")}>
              {q.label}
            </motion.button>
          ))}
          <input type="date" min={popup.minDate} value={needBy} onChange={(e) => setNeedBy(e.target.value)} aria-label="Pick a day" className="h-14 rounded-full border-2 border-line bg-bg px-5 text-lg outline-none focus:border-accent-line [color-scheme:dark]" />
        </div>
        <AnimatePresence mode="wait">
          {needBy && (
            <motion.p key={needBy} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="px-2 text-lg">
              Ready for pickup by <span className="font-semibold">{dayLabel(needBy)}</span>
            </motion.p>
          )}
        </AnimatePresence>
        <p className="px-2 text-faint">Pickup is best. Shipping is possible for an extra cost, worked out once it&apos;s printed.</p>
      </section>

      <section className="space-y-3">
        <FormLabel n={4}>Anything you&apos;d like changed?</FormLabel>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={1000} rows={3} placeholder="Size, wording, a colour mix, shipping instead of pickup..." className="w-full rounded-3xl border-2 border-line bg-bg px-6 py-4 text-xl outline-none transition-colors focus:border-accent-line" aria-label="Customizations" />
      </section>

      <AnimatePresence>{shown && <motion.p key={shown} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: [0, -6, 6, -3, 0] }} className="text-lg text-danger" role="alert">{shown}</motion.p>}</AnimatePresence>
      <div className="flex gap-3">
        <Button type="submit" size="lg" className="flex-1" disabled={busy}>
          {busy ? "One sec..." : "Place my order"}
        </Button>
        <Button variant="ghost" size="lg" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function FormLabel({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-3 text-2xl font-semibold">
      <span className="grid h-9 w-9 place-items-center rounded-full bg-accent text-lg font-bold text-accent-ink">{n}</span>
      {children}
    </p>
  );
}

function Detail({ label, value, big, mono }: { label: string; value: string; big?: boolean; mono?: boolean }) {
  return (
    <div className="rounded-2xl bg-surface p-4">
      <dt className="text-sm font-semibold uppercase tracking-[0.12em] text-faint">{label}</dt>
      <dd className={cn("mt-1 break-all", big ? "text-2xl font-semibold" : "text-xl", mono && "font-mono")}>{value}</dd>
    </div>
  );
}

function Line({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <motion.div layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn("flex justify-between gap-4", good ? "text-success" : "text-muted")}>
      <dt>{label}</dt>
      <dd className="font-mono">{value}</dd>
    </motion.div>
  );
}

function AnimatedCountText({ n }: { n: number }) {
  return (
    <motion.span key={n} initial={{ y: -8, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="inline-block">
      {n}
    </motion.span>
  );
}
