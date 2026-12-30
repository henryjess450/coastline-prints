import { apiError } from "@/lib/api";
import { requestPage } from "@/lib/pages/auth";
import { sendIt } from "@/lib/pages/prints";
import { startRun } from "@/lib/pages/runs";

export const runtime = "nodejs";

/** Print one that's already sliced (its first try didn't get to the printer). /progress says how it went. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.id !== "string" || typeof body.run !== "string" || !/^[\w-]{8,64}$/.test(body.run)) return apiError(400, "Reload the page and try again.");
  void sendIt(page, body.id, Number(body.slot), typeof body.color === "string" ? body.color : null, startRun(body.run, page.id));
  return Response.json({ ok: true });
}
