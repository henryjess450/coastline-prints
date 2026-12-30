import { apiError } from "@/lib/api";
import { checkPagePassword, openPage, PAGE_DAYS, pageCookie, pageSession } from "@/lib/pages/auth";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
type Ctx = { params: Promise<{ slug: string }> };

const cookie = (name: string, value: string, maxAge: number) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${process.env.NODE_ENV === "production" ? "; Secure" : ""}`;

export async function POST(req: Request, { params }: Ctx) {
  const page = await openPage((await params).slug);
  if (!page) return apiError(404, "This page isn't here any more.");
  // Per visitor, and per page in case someone guesses from many addresses.
  if (!rateLimit(`page-login:${clientIp(req)}`, 8, 10 * 60_000).ok || !rateLimit(`page-login:page:${page.id}`, 60, 10 * 60_000).ok) return apiError(429, "Too many tries. Wait 10 minutes.");
  const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password.slice(0, 200) : "";
  if (!checkPagePassword(page, password)) return apiError(401, "That's not it. Try again.");
  return Response.json({ ok: true }, { headers: { "Set-Cookie": cookie(pageCookie(page), pageSession(page), PAGE_DAYS * 86_400) } });
}

/** Log out. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const page = await openPage((await params).slug);
  return Response.json({ ok: true }, page ? { headers: { "Set-Cookie": cookie(pageCookie(page), "", 0) } } : undefined);
}
