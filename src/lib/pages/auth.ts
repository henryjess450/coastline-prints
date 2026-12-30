import "server-only";
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import type { PrintPage } from "@/generated/prisma/client";

/*
 * Print pages (/for/<slug>): private pages you give people so they can see the
 * AMS colours and start prints, within the limits you set. Each has one shared
 * password, kept only as a hash. Until it's set nobody can log in, and a new
 * password logs out every device.
 */

export const PAGE_DAYS = 60;
export const pageCookie = (page: Pick<PrintPage, "id">) => `cp_page_${page.id}`;

const hashOf = (password: string, salt: string) => scryptSync(password, salt, 32).toString("base64url");
const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

/** A page people can open: it exists and is switched on. */
export async function openPage(slug: string) {
  const page = await db.printPage.findUnique({ where: { slug } });
  return page?.active ? page : null;
}

export async function setPagePassword(id: string, password: string) {
  if (password.length < 8) throw new Error("Use at least 8 characters for the password.");
  const salt = randomBytes(16).toString("base64url");
  await db.printPage.update({ where: { id }, data: { salt, hash: hashOf(password, salt) } });
}

export const checkPagePassword = (page: PrintPage, password: string) => !!(page.salt && page.hash) && same(hashOf(password, page.salt), page.hash);

const sign = (exp: string, p: PrintPage) => createHmac("sha256", createHash("sha256").update(`print-page:${process.env.AUTH_SECRET ?? ""}:${p.id}:${p.salt}:${p.hash}`).digest()).update(exp).digest("base64url");

export function pageSession(page: PrintPage, now = Date.now()) {
  const exp = String(now + PAGE_DAYS * 86_400_000);
  return `${exp}.${sign(exp, page)}`;
}

export function validPageSession(page: PrintPage, token: string | undefined, now = Date.now()) {
  const [exp, sig] = (token ?? "").split(".");
  return !!(exp && sig && Number(exp) > now && page.hash && same(sig, sign(exp, page)));
}

/** The page a request is logged in to, or null. */
export async function requestPage(req: Request, slug: string) {
  const page = await openPage(slug);
  if (!page) return null;
  const name = `${pageCookie(page)}=`;
  const c = (req.headers.get("cookie") ?? "").split(";").map((x) => x.trim()).find((x) => x.startsWith(name));
  return validPageSession(page, c?.slice(name.length)) ? page : null;
}

// ── One print's status page ──────────────────────────────────────────────

const jobSign = (jobId: string) => createHmac("sha256", createHash("sha256").update(`print-watch:${process.env.AUTH_SECRET ?? ""}`).digest()).update(jobId).digest("base64url").slice(0, 22);

/** The key in a status page link: the print, signed, so it can't be guessed or changed to another one. */
export const watchToken = (jobId: string) => `${jobId}.${jobSign(jobId)}`;
export function watchedJobId(token: string) {
  const [id, sig] = token.split(".");
  return id && sig && same(sig, jobSign(id)) ? id : null;
}

// ── MakerWorld ───────────────────────────────────────────────────────────

const MW = "makerworld-login";

/** Your Bambu/MakerWorld login token: MakerWorld only gives files to someone logged in. Every page uses it. */
export async function makerworldLogin(): Promise<{ token: string; savedAt: string | null } | null> {
  const row = await db.setting.findUnique({ where: { key: MW } });
  return row ? (JSON.parse(row.value) as { token: string; savedAt: string | null }) : null;
}

export async function saveMakerworldToken(token: string) {
  const value = JSON.stringify({ token, savedAt: new Date().toISOString() });
  await db.setting.upsert({ where: { key: MW }, create: { key: MW, value }, update: { value } });
}
