import { requestIsAdmin } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";

export const runtime = "nodejs";

/** What a print is a print of (see job-photo.ts). */
export async function GET(req: Request) {
  if (!requestIsAdmin(req)) return new Response("Log in", { status: 401 });
  const job = await db.machineJob.findUnique({ where: { id: new URL(req.url).searchParams.get("job") ?? "" }, select: { photoKey: true } });
  const bytes = job?.photoKey ? await getStorage().get(job.photoKey).catch(() => null) : null;
  if (!bytes) return new Response("No photo", { status: 404 });
  return new Response(new Uint8Array(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400" } });
}
