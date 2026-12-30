import "server-only";
import { lookup as dnsLookup } from "node:dns";
import https from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";

/*
 * Downloads from a link someone pasted. The server sits on the home network,
 * so a link must never be able to reach it: only https on port 443, and every
 * address (after DNS, and again on each redirect) must be a public one.
 */

/** A problem worth showing to the person who pasted the link. */
export class LinkError extends Error {}

const blocked = new BlockList();
for (const [net, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) blocked.addSubnet(net, bits, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
// Ranges inside 2000::/3 that wrap an IPv4 address or aren't real hosts.
const oddV6 = new BlockList();
for (const [net, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]] as const) oddV6.addSubnet(net, bits, "ipv6");

export function isPublicAddress(ip: string) {
  const v = isIP(ip);
  if (v === 4) return !blocked.check(ip, "ipv4");
  if (v === 6) return globalV6.check(ip, "ipv6") && !oddV6.check(ip, "ipv6");
  return false;
}

/** DNS that refuses private addresses. The connection uses exactly the addresses checked here. */
const publicLookup: LookupFunction = (host, options, cb) => {
  dnsLookup(host, { ...options, all: true }, (err, list) => {
    if (err) return cb(err, "", 0);
    if (!list.length || list.some((a) => !isPublicAddress(a.address))) return cb(new LinkError("That link doesn't go to a public website."), "", 0);
    if (options.all) (cb as unknown as (e: null, l: typeof list) => void)(null, list);
    else cb(null, list[0].address, list[0].family);
  });
};

export function checkUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new LinkError("That doesn't look like a link.");
  }
  if (url.protocol !== "https:" || (url.port && url.port !== "443") || url.username || url.password) throw new LinkError("Only normal https:// links work.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new LinkError("That link doesn't go to a public website.");
  return url;
}

export type Fetched = { status: number; type: string; name: string | null; body: Uint8Array; url: string };

const UA = "CoastlinePrints/1.0 (+https://coastlineprints.ca)";

function once(url: URL, headers: Record<string, string>, maxBytes: number, signal: AbortSignal, onPart?: (part: number) => void): Promise<Fetched & { location: string | null }> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { lookup: publicLookup, headers: { "User-Agent": UA, Accept: "*/*", ...headers }, signal }, (res) => {
      const status = res.statusCode ?? 0;
      const meta = { status, type: res.headers["content-type"] ?? "", name: fileNameOf(res.headers["content-disposition"]), url: url.href };
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        return resolve({ ...meta, body: new Uint8Array(), location: res.headers.location });
      }
      const tooBig = () => {
        req.destroy();
        reject(new LinkError(`That file is over ${Math.round(maxBytes / 1e6)} MB.`));
      };
      if (Number(res.headers["content-length"] ?? 0) > maxBytes) return tooBig();
      const parts: Buffer[] = [];
      let size = 0;
      res.on("data", (c: Buffer) => {
        size += c.length;
        if (size > maxBytes) return tooBig();
        parts.push(c);
        // Sites that don't say how big the file is get a bar that slows down as it goes.
        const whole = Number(res.headers["content-length"] ?? 0);
        onPart?.(whole ? size / whole : 1 - Math.exp(-size / 8_000_000));
      });
      res.on("end", () => resolve({ ...meta, body: new Uint8Array(Buffer.concat(parts)), location: null }));
      res.on("error", reject);
    });
    req.on("error", reject);
  });
}

function fileNameOf(header: string | undefined) {
  const m = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header ?? "") ?? /filename="?([^";]+)"?/i.exec(header ?? "");
  if (!m) return null;
  try {
    return decodeURIComponent(m[1].trim());
  } catch {
    return m[1].trim();
  }
}

export async function fetchPublic(raw: string | URL, opts: { headers?: Record<string, string>; maxBytes?: number; timeoutMs?: number; onPart?: (part: number) => void } = {}): Promise<Fetched> {
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 90_000);
  let url = checkUrl(raw);
  const origin = url.origin;
  try {
    for (let hop = 0; hop < 6; hop++) {
      // Login headers only ever go to the site they were meant for.
      const r = await once(url, url.origin === origin ? (opts.headers ?? {}) : {}, opts.maxBytes ?? 100_000_000, signal, opts.onPart);
      if (!r.location) return r;
      url = checkUrl(new URL(r.location, url));
    }
  } catch (err) {
    if (err instanceof LinkError) throw err;
    if (signal.aborted) throw new LinkError("That site took too long to answer.");
    throw new LinkError("Couldn't reach that site.");
  }
  throw new LinkError("That link keeps redirecting.");
}
