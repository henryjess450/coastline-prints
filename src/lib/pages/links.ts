import "server-only";
import { fetchPublic, LinkError, checkUrl, type Fetched } from "./fetch";

/*
 * A pasted link → the model file behind it.
 *  - MakerWorld: its API, logged in as you (the token from Admin > Print pages).
 *  - A link straight to a .stl / .3mf / .zip, including files on GitHub.
 *  - Printables, Thingiverse and similar only give files to a person in a
 *    browser, so the page asks for the downloaded file instead.
 */

type Get = typeof fetchPublic;
export type ModelFile = { name: string; bytes: Uint8Array; /** The listing's photo. */ photo?: Uint8Array | null };

const MW = "https://api.bambulab.com/v1/design-service";

export function makerworldIds(url: URL) {
  if (!/(^|\.)makerworld\.com$/i.test(url.hostname)) return null;
  const id = /\/models\/(\d+)/.exec(url.pathname)?.[1];
  if (!id) throw new LinkError("Open the model on MakerWorld and copy the link from there.");
  return { design: id, profile: /profileId-(\d+)/i.exec(url.hash)?.[1] ?? null };
}

type Instance = { id: number; profileId?: number; title?: string; extention?: { modelInfo?: { compatibility?: { devModelName?: string }; otherCompatibility?: { devModelName?: string }[] } } };

/** The print profile in the link, else one made for the A1 Mini ("N1"), else the designer's default. */
export function pickInstance(d: { instances?: Instance[]; defaultInstanceId?: number }, profile: string | null): Instance | undefined {
  const all = d.instances ?? [];
  const mini = (i: Instance) => {
    const m = i.extention?.modelInfo;
    return m?.compatibility?.devModelName === "N1" || !!m?.otherCompatibility?.some((c) => c.devModelName === "N1");
  };
  const def = all.find((i) => i.id === d.defaultInstanceId);
  return all.find((i) => profile && (String(i.id) === profile || String(i.profileId) === profile)) ?? (def && mini(def) ? def : undefined) ?? all.find(mini) ?? def ?? all[0];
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

async function fromMakerworld(ids: { design: string; profile: string | null }, token: string | null, get: Get, onPart?: (part: number) => void): Promise<ModelFile> {
  if (!token) throw new LinkError("MakerWorld isn't connected yet. Ask Henry to add his login in Admin > Print pages, or download the 3MF yourself and drop it here.");
  const r = await get(`${MW}/design/${ids.design}`, { maxBytes: 20_000_000, timeoutMs: 20_000 });
  const d = r.status === 200 ? (jsonOf(r) as (Parameters<typeof pickInstance>[0] & { title?: string; coverUrl?: string }) | null) : null;
  if (!d) throw new LinkError("MakerWorld couldn't find that model.");
  const inst = pickInstance(d, ids.profile);
  if (!inst) throw new LinkError("That model has no print profile to download. Download its STL yourself and drop it here.");
  const file = await profileFile(inst.id, token, get);
  onPart?.(0);
  const cover = d.coverUrl ? get(d.coverUrl, { maxBytes: 15_000_000, timeoutMs: 15_000 }).then((c) => (c.status === 200 ? c.body : null), () => null) : null;
  const got = await get(file.url, { onPart });
  if (got.status !== 200) throw new LinkError("MakerWorld's file link didn't work. Try again.");
  return { name: `${d.title || file.name || "MakerWorld model"}.3mf`, bytes: got.body, photo: await cover };
}

/** Is this token still good? Used when you save it. */
export async function testMakerworldToken(token: string, get: Get = fetchPublic) {
  await profileFile(109644, token, get); // Bambu's own Benchy
}

const BROWSER_ONLY: Record<string, string> = { "printables.com": "Printables", "thingiverse.com": "Thingiverse", "thangs.com": "Thangs", "cults3d.com": "Cults3D", "myminifactory.com": "MyMiniFactory" };

export async function modelFromLink(raw: string, token: string | null, get: Get = fetchPublic, onPart?: (part: number) => void): Promise<ModelFile> {
  const text = raw.trim();
  let url = checkUrl(/^https?:\/\//i.test(text) ? text.replace(/^http:/i, "https:") : `https://${text}`);
  const mw = makerworldIds(url);
  if (mw) return fromMakerworld(mw, token, get, onPart);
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
