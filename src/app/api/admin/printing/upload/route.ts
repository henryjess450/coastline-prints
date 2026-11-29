import { onDemand } from "@config/printers";
import { requestIsAdmin } from "@/lib/admin/auth";
import { createUploadJob, replaceJobFile } from "@/lib/bambu/jobs";
import { NotSlicedError } from "@/lib/bambu/sliced";

export const runtime = "nodejs";

const MAX = 200 * 1024 * 1024;

/** A sliced .gcode.3mf from Admin > Print now: a new print, or the file for one that needed slicing (?job=). */
export async function POST(req: Request) {
  if (!requestIsAdmin(req)) return Response.json({ error: "Please log in again." }, { status: 401 });
  const url = new URL(req.url);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return Response.json({ error: "Choose a file." }, { status: 400 });
  if (file.size > MAX) return Response.json({ error: "That file is over 200 MB." }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const job = url.searchParams.get("job") ? await replaceJobFile(url.searchParams.get("job")!, bytes) : await createUploadJob(url.searchParams.get("printer") ?? onDemand.printerId, file.name, bytes);
    return Response.json({ id: job.id });
  } catch (err) {
    return Response.json({ error: err instanceof NotSlicedError || err instanceof Error ? err.message : "Upload failed." }, { status: 400 });
  }
}
