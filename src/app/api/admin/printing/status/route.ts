import { onDemand } from "@config/printers";
import { requestIsAdmin } from "@/lib/admin/auth";
import { filamentByMonth } from "@/lib/bambu/filament-log";
import { plateOk } from "@/lib/bambu/plate-ok";
import { closeLoadedColours, openColourRequests } from "@/lib/pages/colours";
import { printerLive } from "@/lib/bambu/printer";

export const runtime = "nodejs";

/** Live printer status for Admin > Print now (polled every few seconds). */
export async function GET(req: Request) {
  if (!requestIsAdmin(req)) return Response.json({ error: "Log in" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("printer") ?? onDemand.printerId;
  await closeLoadedColours(id);
  const [live, plateClear, filament, asked] = await Promise.all([printerLive(id), plateOk(id), filamentByMonth(3), openColourRequests()]);
  return Response.json({ ...live, plateClear, filament, asked: asked.map((a) => a.id) }, { headers: { "Cache-Control": "no-store" } });
}
