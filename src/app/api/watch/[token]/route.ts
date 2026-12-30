import { apiError } from "@/lib/api";
import { viewWatch } from "@/lib/pages/watch";

export const runtime = "nodejs";

/** How one print is going, for whoever has its link. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const view = await viewWatch((await params).token);
  return view ? Response.json(view, { headers: { "Cache-Control": "no-store" } }) : apiError(404, "This link has expired.");
}
