import { apiError, logError } from "@/lib/api";
import { requestIsLuca } from "@/lib/luca/auth";
import { LucaError, printIt } from "@/lib/luca/prints";

export const runtime = "nodejs";

/** Yes, print it in this colour. */
export async function POST(req: Request) {
  if (!(await requestIsLuca(req))) return apiError(401, "Log in again.");
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const id = typeof body?.id === "string" ? body.id : "";
  try {
    await printIt(id, Number(body?.slot), typeof body?.color === "string" ? body.color : null);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof LucaError) return apiError(400, err.message);
    logError("luca:print", err);
    return apiError(500, "That didn't work. Try again.");
  }
}
