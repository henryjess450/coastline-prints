import { apiError, logError } from "@/lib/api";
import { makerworldToken, requestIsLuca } from "@/lib/luca/auth";
import { LinkError } from "@/lib/luca/fetch";
import { modelFromLink } from "@/lib/luca/links";
import { LucaError, prepare } from "@/lib/luca/prints";
import { rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

const MAX = 100_000_000;

/** A link or a file → sliced and waiting for "print". */
export async function POST(req: Request) {
  if (!(await requestIsLuca(req))) return apiError(401, "Log in again.");
  if (!rateLimit("luca-model", 40, 60 * 60_000).ok) return apiError(429, "That's a lot of models. Try again in an hour.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX + 100_000) return apiError(400, "That file is over 100 MB.");
  try {
    const form = await req.formData();
    const text = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : "");
    const slot = Number(text("slot") || NaN);
    const scale = Number(text("scale") || 100);
    const plate = Number(text("plate")) || undefined;
    if (!Number.isInteger(slot)) return apiError(400, "Pick a colour first.");
    if (!(scale >= 5 && scale <= 1000)) return apiError(400, "Pick a size between 5% and 1000%.");
    if (plate !== undefined && !(Number.isInteger(plate) && plate > 0)) return apiError(400, "Pick a plate.");
    const file = form.get("file");
    const model = file instanceof File && file.size ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : await modelFromLink(text("link").slice(0, 2000), await makerworldToken());
    if (model.bytes.byteLength > MAX) return apiError(400, "That file is over 100 MB.");
    const supports = text("supports");
    return Response.json(await prepare(model, { slot, scale, plate, pick: text("pick") || undefined, supports: supports === "on" ? true : supports === "off" ? false : null }));
  } catch (err) {
    if (err instanceof LucaError || err instanceof LinkError) return apiError(400, err.message);
    logError("luca:model", err);
    return apiError(500, "Something went wrong with that one. Try again.");
  }
}
