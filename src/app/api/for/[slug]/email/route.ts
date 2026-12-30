import { apiError, logError } from "@/lib/api";
import { requestPage } from "@/lib/pages/auth";
import { PageError } from "@/lib/pages/prints";
import { emailWatch } from "@/lib/pages/watch";

export const runtime = "nodejs";

/** "Email me with a status page": only ever to the address set in the admin. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  try {
    return Response.json({ sentTo: await emailWatch(page, typeof body?.id === "string" ? body.id : "") });
  } catch (err) {
    if (err instanceof PageError) return apiError(400, err.message);
    logError("page:email", err);
    return apiError(500, "That didn't work. Try again.");
  }
}
