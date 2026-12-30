import "server-only";
import { multicolour } from "@/lib/model/recolour";
import { fetchPublic, LinkError, checkUrl, type Fetched } from "./fetch";

/*
 * A pasted link → the model file behind it.
 *  - MakerWorld: its API, logged in as you (the token from Admin > Print pages).
 *  - A link straight to a .stl / .3mf / .zip, including files on GitHub.
 *  - Printables, Thingiverse and similar only give files to a person in a
 *    browser, so the page asks for the downloaded file instead.
 */

type Get = typeof fetchPublic;
export type ModelFile = { name: string; bytes: Uint8Array; /** The listing's photo. */ photo?: Uint8Array | null; /** Set when we took the listing's multicolour version (`using`) over its usual one. */ swapped?: { using: string; usual: string } };

const MW = "https://api.bambulab.com/v1/design-service";

export function makerworldIds(url: URL) {
  if (!/(^|\.)makerworld\.com$/i.test(url.hostname)) return null;
  const id = /\/models\/(\d+)/.exec(url.pathname)?.[1];
  if (!id) throw new LinkError("Open the model on MakerWorld and copy the link from there.");
  return { design: id, profile: /profileId-(\d+)/i.exec(url.hash)?.[1] ?? null };
}

type Plate = { index?: number; filaments?: { type?: string; color?: string }[] };
type Instance = { id: number; profileId?: number; title?: string; printCount?: number; extention?: { modelInfo?: { plates?: Plate[]; compatibility?: { devModelName?: string }; otherCompatibility?: { devModelName?: string }[] } } };

const forMini = (i: Instance) => {
  const m = i.extention?.modelInfo;
  return m?.compatibility?.devModelName === "N1" || !!m?.otherCompatibility?.some((c) => c.devModelName === "N1");
};

/** How many colours a plate prints in. Support material doesn't count. */
const plateColours = (p: Plate) => new Set((p.filaments ?? []).filter((f) => /^(PLA|PETG)/i.test(f.type ?? "")).map((f) => f.color?.toUpperCase())).size;
const colourCount = (i: Instance) => Math.max(0, ...(i.extention?.modelInfo?.plates ?? []).map(plateColours));

/**
 * The version to print: a multicolour one if the listing has it, with the usual
 * one it replaced. MakerWorld puts the default version's number in every link,
 * so only a link to another version counts as having chosen one.
 */
export function pickVersion(d: Parameters<typeof pickInstance>[0], profile: string | null): { inst?: Instance; usual?: Instance } {
  const usual = pickInstance(d, profile);
  if (!usual || colourCount(usual) > 1) return { inst: usual };
  const chosen = !!profile && usual.id !== d.defaultInstanceId && [String(usual.id), String(usual.profileId)].includes(profile);
  if (chosen) return { inst: usual };
  // Four colours is one AMS. Then the ones made for this printer, then the most printed.
  const rank = (i: Instance) => [colourCount(i) <= 4 ? 0 : 1, i.extention?.modelInfo?.compatibility?.devModelName === "N1" ? 0 : 1, -(i.printCount ?? 0)];
  const multi = (d.instances ?? []).filter((i) => colourCount(i) > 1 && forMini(i)).sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  })[0];
  return multi ? { inst: multi, usual } : { inst: usual };
}

/** The print profile in the link, else one made for the A1 Mini ("N1"), else the designer's default. */
export function pickInstance(d: { instances?: Instance[]; defaultInstanceId?: number }, profile: string | null): Instance | undefined {
  const all = d.instances ?? [];
  const def = all.find((i) => i.id === d.defaultInstanceId);
  return all.find((i) => profile && (String(i.id) === profile || String(i.profileId) === profile)) ?? (def && forMini(def) ? def : undefined) ?? all.find(forMini) ?? def ?? all[0];
}

const jsonOf = (r: Fetched) => {
  try {
    return JSON.parse(new TextDecoder().decode(r.body)) as Record<string, unknown>;
  } catch {
    return null;
  }
};

/** Asks MakerWorld for a profile's file address. */
async function profileFile(instance: number, token: string, get: Get) {
  const r = await get(`${MW}/instance/${instance}/f3mf?type=download`, { headers: { Authorization: `Bearer ${token}` }, maxBytes: 1_000_000, timeoutMs: 20_000 });
  const body = jsonOf(r);
  if (r.status === 200 && typeof body?.url === "string") return { url: body.url, name: typeof body.name === "string" ? body.name : null };
  if (r.status === 401 || r.status === 403) throw new LinkError("MakerWorld wants a fresh login. Ask Henry to renew it in Admin > Print pages, or download the 3MF yourself and drop it here.");
  throw new LinkError("MakerWorld wouldn't hand over that file right now. Download the 3MF yourself and drop it here.");
}

async function fromMakerworld(ids: { design: string; profile: string | null }, token: string | null, get: Get, onPart?: (part: number) => void, version?: string): Promise<ModelFile> {
  if (!token) throw new LinkError("MakerWorld isn't connected yet. Ask Henry to add his login in Admin > Print pages, or download the 3MF yourself and drop it here.");
  const r = await get(`${MW}/design/${ids.design}`, { maxBytes: 20_000_000, timeoutMs: 20_000 });
  const d = r.status === 200 ? (jsonOf(r) as (Parameters<typeof pickInstance>[0] & { title?: string; coverUrl?: string }) | null) : null;
  if (!d) throw new LinkError("MakerWorld couldn't find that model.");
  const asked = version ? d.instances?.find((i) => String(i.id) === version) : undefined;
  const { inst, usual } = asked ? { inst: asked, usual: undefined } : pickVersion(d, ids.profile);
  if (!inst) throw new LinkError("That model has no print profile to download. Download its STL yourself and drop it here.");
  const cover = d.coverUrl ? get(d.coverUrl, { maxBytes: 15_000_000, timeoutMs: 15_000 }).then((c) => (c.status === 200 ? c.body : null), () => null) : null;
  const download = async (i: Instance) => {
    const file = await profileFile(i.id, token, get);
    onPart?.(0);
    const got = await get(file.url, { onPart });
    if (got.status !== 200) throw new LinkError("MakerWorld's file link didn't work. Try again.");
    return { name: `${d.title || file.name || "MakerWorld model"}.3mf`, bytes: got.body };
  };
  let file = await download(inst);
  let swapped: ModelFile["swapped"];
  if (usual) {
    // Some only change colour partway up, which we can't print: then the usual version is the better one.
    const plates = (inst.extention?.modelInfo?.plates ?? []).flatMap((p, i) => (plateColours(p) > 1 ? [p.index ?? i + 1] : []));
    if (multicolour(file.bytes, plates)) swapped = { using: inst.title || "multicolour", usual: String(usual.id) };
    else file = await download(usual);
  }
  return { ...file, photo: await cover, swapped };
}

/** What a link is, for the list of saved ones: its name, and a photo when MakerWorld has one. */
export async function aboutLink(raw: string, get: Get = fetchPublic): Promise<{ link: string; title: string; photo: Uint8Array | null }> {
  const text = raw.trim();
  if (!text) throw new LinkError("Paste a link first.");
  const url = checkUrl(/^https?:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`);
  const link = url.toString();
  const mw = makerworldIds(url);
  if (mw) {
    const r = await get(`${MW}/design/${mw.design}`, { maxBytes: 20_000_000, timeoutMs: 20_000 });
    const d = r.status === 200 ? (jsonOf(r) as { title?: string; coverUrl?: string } | null) : null;
    if (!d) throw new LinkError("MakerWorld couldn't find that model.");
    const photo = d.coverUrl ? await get(d.coverUrl, { maxBytes: 15_000_000, timeoutMs: 15_000 }).then((c) => (c.status === 200 ? c.body : null), () => null) : null;
    return { link, title: (d.title || "MakerWorld model").slice(0, 100), photo };
  }
  // "…/model/3161-3d-benchy" → "3d benchy"
  let last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    last = decodeURIComponent(last);
  } catch {
    /* as it is */
  }
  const title = last.replace(/\.(stl|3mf|zip)$/i, "").replace(/^(thing:)?\d+-?/, "").replace(/[-_+]+/g, " ").trim();
  return { link, title: (title ? title[0].toUpperCase() + title.slice(1) : url.hostname.replace(/^www\./, "")).slice(0, 100), photo: null };
}

/** Is this token still good? Used when you save it. */
export async function testMakerworldToken(token: string, get: Get = fetchPublic) {
  await profileFile(109644, token, get); // Bambu's own Benchy
}

const BROWSER_ONLY: Record<string, string> = { "printables.com": "Printables", "thingiverse.com": "Thingiverse", "thangs.com": "Thangs", "cults3d.com": "Cults3D", "myminifactory.com": "MyMiniFactory" };

export async function modelFromLink(raw: string, token: string | null, get: Get = fetchPublic, onPart?: (part: number) => void, version?: string): Promise<ModelFile> {
  const text = raw.trim();
  let url = checkUrl(/^https?:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`);
  const mw = makerworldIds(url);
  if (mw) return fromMakerworld(mw, token, get, onPart, version);
  const site = Object.entries(BROWSER_ONLY).find(([h]) => url.hostname === h || url.hostname.endsWith(`.${h}`));
  if (site && !/\.(stl|3mf|zip)$/i.test(url.pathname)) throw new LinkError(`${site[1]} only lets people download, not websites. Download the file there and drop it here.`);
  const gh = url.hostname === "github.com" && /^\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/.exec(url.pathname);
  if (gh) url = new URL(`https://raw.githubusercontent.com/${gh[1]}/${gh[2]}`);
  if (/(^|\.)dropbox\.com$/.test(url.hostname)) url.searchParams.set("dl", "1");

  onPart?.(0);
  const r = await get(url, { onPart });
  if (r.status !== 200) throw new LinkError(`That site said no (${r.status}). Download the file yourself and drop it here.`);
  if (/^text\/html/i.test(r.type)) throw new LinkError("That link opens a page, not a file. Copy the link of the download itself, or download the file and drop it here.");
  let last = new URL(r.url).pathname.split("/").pop() ?? "";
  try {
    last = decodeURIComponent(last);
  } catch {
    /* keep it as it is */
  }
  return { name: r.name || last || "model", bytes: r.body };
}
