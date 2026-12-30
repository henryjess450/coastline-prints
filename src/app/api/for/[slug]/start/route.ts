import { apiError, logError } from "@/lib/api";
import { makerworldLogin, requestPage } from "@/lib/pages/auth";
import { LinkError } from "@/lib/pages/fetch";
import { modelFromLink } from "@/lib/pages/links";
import { PageError, prepare } from "@/lib/pages/prints";
import { startRun } from "@/lib/pages/runs";
import { rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

const MAX = 100_000_000;

/** A link or a file → sliced → on the printer. Answers once slicing starts; /progress has the rest. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  if (!rateLimit(`page-model:${page.id}`, 40, 60 * 60_000).ok) return apiError(429, "That's a lot of models. Try again in an hour.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX + 100_000) return apiError(400, "That file is over 100 MB.");
  try {
    const form = await req.formData();
    const text = (k: string) => (typeof form.get(k) === "string" ? (form.get(k) as string) : "");
    const slot = Number(text("slot") || NaN);
    const scale = Number(text("scale") || 100);
    const plate = Number(text("plate")) || undefined;
    if (!/^[\w-]{8,64}$/.test(text("run"))) return apiError(400, "Reload the page and try again.");
    if (!Number.isInteger(slot)) return apiError(400, "Pick a colour first.");
    if (!(scale >= 5 && scale <= 1000)) return apiError(400, "Pick a size between 5% and 1000%.");
    if (plate !== undefined && !(Number.isInteger(plate) && plate > 0)) return apiError(400, "Pick a plate.");
    const report = startRun(text("run"), page.id);
    const file = form.get("file");
    const model = file instanceof File && file.size ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : await modelFromLink(text("link").slice(0, 2000), (await makerworldLogin())?.token ?? null, undefined, (part) => report("download", part));
    if (model.bytes.byteLength > MAX) return apiError(400, "That file is over 100 MB.");
    report("download", 1);
    const supports = text("supports");
    return Response.json(await prepare(page, model, { slot, color: text("color") || null, scale, plate, pick: text("pick") || undefined, supports: supports === "on" ? true : supports === "off" ? false : null }, report));
  } catch (err) {
    if (err instanceof PageError || err instanceof LinkError) return apiError(400, err.message);
    logError("page:start", err);
    return apiError(500, "Something went wrong with that one. Try again.");
  }
}
