import "server-only";
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";

/*
 * Luca's private page (/luca): see the AMS colours, start a print. One shared
 * password, set in Admin > Print now and kept only as a hash. Until it's set
 * the page can't be opened. A new password logs out every device.
 */

export const LUCA_COOKIE = "cp_luca";
export const LUCA_DAYS = 60;
const KEY = "luca-page";

type Saved = { salt?: string; hash?: string; makerworldToken?: string; tokenSavedAt?: string };

async function saved(): Promise<Saved> {
  const row = await db.setting.findUnique({ where: { key: KEY } });
  return row ? (JSON.parse(row.value) as Saved) : {};
}

async function save(patch: Saved) {
  const value = JSON.stringify({ ...(await saved()), ...patch });
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

const hashOf = (password: string, salt: string) => scryptSync(password, salt, 32).toString("base64url");
const same = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export async function setLucaPassword(password: string) {
  if (password.length < 8) throw new Error("Use at least 8 characters.");
  const salt = randomBytes(16).toString("base64url");
  await save({ salt, hash: hashOf(password, salt) });
}

export async function checkLucaPassword(password: string) {
  const s = await saved();
  return !!(s.salt && s.hash) && same(hashOf(password, s.salt), s.hash);
}

const sign = (exp: string, s: Saved) => createHmac("sha256", createHash("sha256").update(`luca:${process.env.AUTH_SECRET ?? ""}:${s.salt}:${s.hash}`).digest()).update(exp).digest("base64url");

export async function lucaSession(now = Date.now()) {
  const exp = String(now + LUCA_DAYS * 86_400_000);
  return `${exp}.${sign(exp, await saved())}`;
}

export async function validLucaSession(token: string | undefined, now = Date.now()) {
  const [exp, sig] = (token ?? "").split(".");
  if (!exp || !sig || !(Number(exp) > now)) return false;
  const s = await saved();
  return !!s.hash && same(sig, sign(exp, s));
}

export async function requestIsLuca(req: Request) {
  const c = (req.headers.get("cookie") ?? "").split(";").map((x) => x.trim()).find((x) => x.startsWith(`${LUCA_COOKIE}=`));
  return validLucaSession(c?.slice(LUCA_COOKIE.length + 1));
}

/** Your Bambu/MakerWorld login token: MakerWorld only gives files to someone logged in. */
export const makerworldToken = async () => (await saved()).makerworldToken ?? null;
export const saveMakerworldToken = (token: string | null) => save({ makerworldToken: token ?? undefined, tokenSavedAt: token ? new Date().toISOString() : undefined });

/** For the admin: what's set, never the values. */
export async function lucaSettings() {
  const s = await saved();
  return { password: !!s.hash, makerworld: !!s.makerworldToken, tokenSavedAt: s.makerworldToken ? (s.tokenSavedAt ?? null) : null };
}
