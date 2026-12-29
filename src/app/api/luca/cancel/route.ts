import { apiError, logError } from "@/lib/api";
import { requestIsLuca } from "@/lib/luca/auth";
import { LucaError, removeIt } from "@/lib/luca/prints";

export const runtime = "nodejs";

/** Take a print out of the line (not one that has started). */
export async function POST(req: Request) {
  if (!(await requestIsLuca(req))) return apiError(401, "Log in again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  try {
    await removeIt(id);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof LucaError) return apiError(400, err.message);
    logError("luca:cancel", err);
    return apiError(500, "That didn't work. Try again.");
  }
}
