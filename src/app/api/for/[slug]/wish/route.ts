import { apiError, logError } from "@/lib/api";
import { db } from "@/lib/db";
import { requestPage } from "@/lib/pages/auth";
import { LinkError } from "@/lib/pages/fetch";
import { PageError } from "@/lib/pages/prints";
import { addWish, removeWishes } from "@/lib/pages/wishes";
import { rateLimit } from "@/lib/ratelimit";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ slug: string }> };

/** A saved link's photo (?id=). */
export async function GET(req: Request, { params }: Ctx) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  const wish = await db.printWish.findFirst({ where: { id: new URL(req.url).searchParams.get("id") ?? "", pageId: page.id } });
  const bytes = wish?.photoKey ? await getStorage().get(wish.photoKey).catch(() => null) : null;
  if (!bytes) return apiError(404, "No photo.");
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
}

/** Save a link for later ({ link }), or take one off the list ({ remove: id }). */
export async function POST(req: Request, { params }: Ctx) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  if (!rateLimit(`page-wish:${page.id}`, 120, 60 * 60_000).ok) return apiError(429, "That's a lot at once. Try again in an hour.");
  const body = (await req.json().catch(() => null)) as { link?: unknown; remove?: unknown } | null;
  try {
    if (typeof body?.remove === "string") await removeWishes({ pageId: page.id, id: body.remove });
    else await addWish(page, String(body?.link ?? "").slice(0, 2000));
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof PageError || err instanceof LinkError) return apiError(400, err.message);
    logError("page:wish", err);
    return apiError(500, "That didn't work. Try again.");
  }
}
