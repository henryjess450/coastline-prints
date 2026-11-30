import { onDemand } from "@config/printers";
import { pickup } from "@config/pickup";

/*
 * The print window: a job may start no earlier than `earliestStart` (or
 * `weekendStart` on Saturday and Sunday) and must
 * finish by `mustEndBy` (shop time). Pure functions, so they're easy to test.
 */

const TZ = pickup.timeZone;

/** Minutes past midnight, shop time, and that day's date "YYYY-MM-DD". */
function shopClock(at: Date, tz = TZ) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(at).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60 };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** The real instant of a shop-time wall clock on a given shop date. */
export function shopTime(date: string, hhmm: string, tz = TZ): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  // Start from the UTC reading, then correct by the zone's offset (twice, for DST edges).
  let t = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 2; i++) {
    const c = shopClock(new Date(t), tz);
    const want = Date.UTC(y, mo - 1, d, h, mi);
    const got = Date.UTC(Number(c.date.slice(0, 4)), Number(c.date.slice(5, 7)) - 1, Number(c.date.slice(8, 10)), 0, 0) + Math.round(c.minutes) * 60_000;
    t += want - got;
  }
  return new Date(t);
}

const nextDate = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export type WindowCheck =
  | { ok: true; endsAt: Date }
  /** Can't run now; `startAt` is the soonest it can, and still end in time. */
  | { ok: false; reason: "too-late" | "too-early"; startAt: Date; endsAt: Date; cutoff: Date }
  /** Longer than a whole day's window: never fits. */
  | { ok: false; reason: "too-long"; cutoff: Date };

type Rules = { mustEndBy: string; earliestStart: string; weekendStart?: string; bufferMin: number };

/** The earliest start on a shop date: weekdays use `earliestStart`, Saturday and Sunday `weekendStart`. */
export function earliestOn(date: string, rules: Rules = onDemand) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return (day === 0 || day === 6) && rules.weekendStart ? rules.weekendStart : rules.earliestStart;
}

export function checkWindow(printSeconds: number, now = new Date(), rules: Rules = onDemand): WindowCheck {
  const runMs = (printSeconds + rules.bufferMin * 60) * 1000;
  const { date, minutes } = shopClock(now);
  const cutoff = shopTime(date, rules.mustEndBy);
  const dayLength = (d: string) => (toMin(rules.mustEndBy) - toMin(earliestOn(d, rules))) * 60_000;
  // Too long for even the longest day (a weekday).
  if (runMs > (toMin(rules.mustEndBy) - toMin(rules.earliestStart)) * 60_000) return { ok: false, reason: "too-long", cutoff };
  const early = minutes < toMin(earliestOn(date, rules));
  if (!early) {
    const endsAt = new Date(now.getTime() + runMs);
    if (endsAt <= cutoff) return { ok: true, endsAt };
  }
  // The first morning (today if it's still early, else from tomorrow) with a long enough day.
  let d = early ? date : nextDate(date);
  for (let i = 0; i < 7 && runMs > dayLength(d); i++) d = nextDate(d);
  const startAt = shopTime(d, earliestOn(d, rules));
  return { ok: false, reason: early && d === date ? "too-early" : "too-late", startAt, endsAt: new Date(startAt.getTime() + runMs), cutoff: shopTime(d, rules.mustEndBy) };
}

/** "9:15 pm" */
export function clockLabel(at: Date, tz = TZ) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(at).replace(/\./g, "").replace(/\s?([ap])m/i, " $1m");
}

/** "Sat 9:15 pm" or "9:15 pm" if today. */
export function whenLabel(at: Date, now = new Date(), tz = TZ) {
  const same = shopClock(at, tz).date === shopClock(now, tz).date;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, weekday: "short" }).format(at);
  return same ? clockLabel(at, tz) : `${day} ${clockLabel(at, tz)}`;
}

export function durationLabel(seconds: number) {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}
