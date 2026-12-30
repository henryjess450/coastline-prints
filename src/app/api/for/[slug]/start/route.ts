import { apiError, logError } from "@/lib/api";
import { makerworldLogin, requestPage } from "@/lib/pages/auth";
import { LinkError } from "@/lib/pages/fetch";
import { modelFromLink } from "@/lib/pages/links";
import type { ModelFile } from "@/lib/pages/links";
import { PageError, prepare, type PrepareOpts } from "@/lib/pages/prints";
import { startRun } from "@/lib/pages/runs";
import { rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

const MAX = 100_000_000;

/** The last download, so answering "which plate?" or "which colours?" doesn't fetch it again. Just one: the server is small. */
let last: { key: string; model: ModelFile; at: number } | null = null;
const KEEP_MS = 10 * 60_000, KEEP_BYTES = 40_000_000;

async function fromLink(pageId: string, link: string, version: string, onPart: (part: number) => void) {
  const key = `${pageId} ${version} ${link}`;
  if (last?.key === key && Date.now() - last.at < KEEP_MS) return last.model;
  last = null;
  const model = await modelFromLink(link, (await makerworldLogin())?.token ?? null, undefined, onPart, version || undefined);
  if (model.bytes.byteLength <= KEEP_BYTES) last = { key, model, at: Date.now() };
  return model;
}

/** "one", or {"2":{"slot":1,"color":"#FFFFFF"}}: the spool for each colour in the file. */
function readColours(text: string): PrepareOpts["colours"] | null {
  if (!text) return undefined;
  if (text === "one") return "one";
  try {
    const all = Object.entries(JSON.parse(text) as Record<string, { slot?: unknown; color?: unknown }>);
    if (!all.length || all.length > 64 || !all.every(([n, p]) => /^\d{1,3}$/.test(n) && Number.isInteger(p?.slot) && (p.color === null || typeof p.color === "string"))) return null;
    return Object.fromEntries(all) as Record<string, { slot: number; color: string | null }>;
  } catch {
    return null;
  }
}

/** A link or a file → sliced → on the printer. Answers once slicing starts; /progress has the rest. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const page = await requestPage(req, (await params).slug);
  if (!page) return apiError(401, "Log in again.");
  if (!rateLimit(`page-model:${page.id}`, 80, 60 * 60_000).ok) return apiError(429, "That's a lot of models. Try again in an hour.");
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
    const colours = readColours(text("colours"));
    if (colours === null) return apiError(400, "Pick a spool for every colour.");
    const report = startRun(text("run"), page.id);
    const file = form.get("file");
    const model = file instanceof File && file.size ? { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) } : await fromLink(page.id, text("link").slice(0, 2000), text("version").slice(0, 20), (part) => report("download", part));
    if (model.bytes.byteLength > MAX) return apiError(400, "That file is over 100 MB.");
    report("download", 1);
    const supports = text("supports");
    return Response.json(await prepare(page, model, { look: text("look") === "1", slot, color: text("color") || null, scale, plate, pick: text("pick") || undefined, colours, supports: supports === "on" ? true : supports === "off" ? false : null }, report));
  } catch (err) {
    if (err instanceof PageError || err instanceof LinkError) return apiError(400, err.message);
    logError("page:start", err);
    return apiError(500, "Something went wrong with that one. Try again.");
  }
}
