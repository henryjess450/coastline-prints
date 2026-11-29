import { onDemand } from "@config/printers";
import { requestIsAdmin } from "@/lib/admin/auth";
import { snapshot } from "@/lib/bambu/camera";

export const runtime = "nodejs";

/** One picture from the printer's camera. */
export async function GET(req: Request) {
  if (!requestIsAdmin(req)) return new Response("Log in", { status: 401 });
  try {
    const jpg = await snapshot(new URL(req.url).searchParams.get("printer") ?? onDemand.printerId);
    return new Response(new Uint8Array(jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
  } catch (err) {
    return new Response(err instanceof Error ? err.message : "No picture", { status: 502 });
  }
}
