import { apiError } from "@/lib/api";
import { requestPage } from "@/lib/pages/auth";
import { pageStatus } from "@/lib/pages/prints";

export const runtime = "nodejs";

/** AMS colours, printer state, what's used of the allowance and this page's own prints (polled). */
export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  return Response.json(await pageStatus(page), { headers: { "Cache-Control": "no-store" } });
}
