import { snapshot } from "@/lib/bambu/camera";
import { checkApprovalToken } from "@/lib/bambu/jobs";
import { db } from "@/lib/db";

export const runtime = "nodejs";

/** The plate camera for the email's approve page (the link's token is the key). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!checkApprovalToken(id, new URL(req.url).searchParams.get("t") ?? "")) return new Response("Not found", { status: 404 });
  const job = await db.machineJob.findUnique({ where: { id } });
  if (!job) return new Response("Not found", { status: 404 });
  try {
    return new Response(new Uint8Array(await snapshot(job.printerId)), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
  } catch {
    return new Response("No picture", { status: 502 });
  }
}
