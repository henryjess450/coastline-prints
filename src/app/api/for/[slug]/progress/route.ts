import { apiError } from "@/lib/api";
import { requestPage } from "@/lib/pages/auth";
import { viewRun } from "@/lib/pages/runs";

export const runtime = "nodejs";

/** How far a print has got on its way to the printer (?run=), for the loading screen. */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  return Response.json({ run: viewRun(new URL(req.url).searchParams.get("run") ?? "", page.id) }, { headers: { "Cache-Control": "no-store" } });
}
