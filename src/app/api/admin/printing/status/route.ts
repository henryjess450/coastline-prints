import { onDemand } from "@config/printers";
import { requestIsAdmin } from "@/lib/admin/auth";
import { printerLive } from "@/lib/bambu/printer";

export const runtime = "nodejs";

/** Live printer status for Admin > Print now (polled every few seconds). */
export async function GET(req: Request) {
  if (!requestIsAdmin(req)) return Response.json({ error: "Log in" }, { status: 401 });
  return Response.json(await printerLive(new URL(req.url).searchParams.get("printer") ?? onDemand.printerId), { headers: { "Cache-Control": "no-store" } });
}
