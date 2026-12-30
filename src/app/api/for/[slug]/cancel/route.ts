import { apiError, logError } from "@/lib/api";
import { requestPage } from "@/lib/pages/auth";
import { PageError, removeIt } from "@/lib/pages/prints";

export const runtime = "nodejs";

/** Take a print out of the line (not one that has started). */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    await removeIt(page, typeof body?.id === "string" ? body.id : "");
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof PageError) return apiError(400, err.message);
    logError("page:cancel", err);
    return apiError(500, "That didn't work. Try again.");
  }
}
