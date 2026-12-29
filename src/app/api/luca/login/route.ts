import { checkLucaPassword, LUCA_COOKIE, LUCA_DAYS, lucaSession } from "@/lib/luca/auth";
import { apiError } from "@/lib/api";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

const cookie = (value: string, maxAge: number) => `${LUCA_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

export async function POST(req: Request) {
  // Per visitor, and overall in case someone guesses from many addresses.
  if (!rateLimit(`luca-login:${clientIp(req)}`, 8, 10 * 60_000).ok || !rateLimit("luca-login", 60, 10 * 60_000).ok) return apiError(429, "Too many tries. Wait 10 minutes.");
  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
  if (!(await checkLucaPassword(password))) return apiError(401, "That's not it. Try again.");
  return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie(await lucaSession(), LUCA_DAYS * 86_400) } });
}

/** Log out. */
export async function DELETE() {
  return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie("", 0) } });
}
