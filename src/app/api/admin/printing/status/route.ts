import { onDemand } from "@config/printers";
import { requestIsAdmin } from "@/lib/admin/auth";
import { plateOk } from "@/lib/bambu/plate-ok";
import { printerLive } from "@/lib/bambu/printer";

export const runtime = "nodejs";

/** Live printer status for Admin > Print now (polled every few seconds). */
export async function GET(req: Request) {
  if (!requestIsAdmin(req)) return Response.json({ error: "Log in" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("printer") ?? onDemand.printerId;
  const [live, plateClear] = await Promise.all([printerLive(id), plateOk(id)]);
  return Response.json({ ...live, plateClear }, { headers: { "Cache-Control": "no-store" } });
}
