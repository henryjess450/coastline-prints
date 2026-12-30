import { apiError, logError } from "@/lib/api";
import { requestPage } from "@/lib/pages/auth";
import { askColour, takeBackColour } from "@/lib/pages/colours";
import { PageError } from "@/lib/pages/prints";

export const runtime = "nodejs";

const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : undefined);

/** Ask for a colour in the AMS, or take a request back ({ takeBack: id }). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const back = text(body?.takeBack);
  try {
    if (back) await takeBackColour(page.id, back);
    else await askColour(page, { colour: text(body?.colour), other: text(body?.other) });
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof PageError) return apiError(400, err.message);
    logError("page:colour", err);
    return apiError(500, "That didn't work. Try again.");
  }
}
