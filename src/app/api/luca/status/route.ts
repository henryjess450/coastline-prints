import { apiError } from "@/lib/api";
import { requestIsLuca } from "@/lib/luca/auth";
import { lucaStatus } from "@/lib/luca/prints";

export const runtime = "nodejs";

/** AMS colours, printer state and Luca's own prints (polled by /luca). */
export async function GET(req: Request) {
  if (!(await requestIsLuca(req))) return apiError(401, "Log in again.");
  return Response.json(await lucaStatus(), { headers: { "Cache-Control": "no-store" } });
}
