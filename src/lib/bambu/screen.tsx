import "server-only";
import { ImageResponse } from "next/og";
import { unzipSync, zipSync, type Zippable } from "fflate";
import { readFileSync } from "node:fs";
import path from "node:path";
import { loadFonts } from "@/lib/receipt/render";

/*
 * What the A1 Mini's screen shows while it prints an order: the printer takes
 * the plate picture from the print file, so we swap it for a Coastline badge
 * (logo, the customer's first name and last initial, the order number) and
 * name the print "CP-1234-ABCD · Sam R.". Print pages get the same badge with
 * the person's name and what they're printing. The pause and stop buttons are the
 * printer's own and stay as they are.
 */

const NAVY = "#0E4470";
const SUN = "#E8C36A";
const SKY = "#86B8E8";

/** "Sam Rivers" → "Sam R." (the screen is visible to anyone in the room). */
export function screenName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  const first = parts[0].slice(0, 14);
  return parts.length > 1 ? `${first} ${parts[parts.length - 1][0].toUpperCase()}.` : first;
}

/** The name the printer shows for the print. */
export const screenTitle = (orderNumber: string, fullName: string) => [orderNumber, screenName(fullName)].filter(Boolean).join(" · ").slice(0, 60);

export type ScreenBrand = "coastline" | "lightlab";

/** LightLab: black like its emails, with the white logo. */
const LIGHTLAB = { bg: "#000000", logo: "lightlab-logo-dark.png", name: "#ffffff", number: "#5fb3cf" };

const logoCache = new Map<string, string>();
function brandImage(file: string) {
  let uri = logoCache.get(file);
  if (!uri) {
    uri = `data:image/png;base64,${readFileSync(path.resolve(/* turbopackIgnore: true */ process.cwd(), "public/brand", file)).toString("base64")}`;
    logoCache.set(file, uri);
  }
  return uri;
}

/** The badge, 512×512 PNG. Coastline: logo over a white ticket with the name and order number, on navy. LightLab: its logo, name and order number on black. */
export async function renderBadge(opts: { orderNumber: string; name: string; size?: number; brand?: ScreenBrand }): Promise<Uint8Array> {
  const size = opts.size ?? 512;
  const k = size / 512;
  const fonts = loadFonts();
  const name = screenName(opts.name);
  // An order number, or what's printing (which can be long).
  const line = opts.orderNumber.length > 26 ? `${opts.orderNumber.slice(0, 25).trimEnd()}…` : opts.orderNumber;
  const small = line.length > 16 ? 0.68 : 1;
  const ll = opts.brand === "lightlab" ? LIGHTLAB : null;
  const bg = ll?.bg ?? NAVY;
  const tree = (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", width: "100%", height: "100%", background: bg, fontFamily: fonts.family }}>
      {ll ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={brandImage(ll.logo)} width={420 * k} height={165 * k} alt="" style={{ marginBottom: 18 * k }} />
          {name && <div style={{ display: "flex", color: ll.name, fontSize: (name.length > 10 ? 64 : 80) * k, fontWeight: 700, lineHeight: 1.1, marginTop: 8 * k }}>{name}</div>}
          <div style={{ display: "flex", color: ll.number, fontSize: 46 * small * k, fontWeight: 400, marginTop: 10 * k, letterSpacing: 1 * k }}>{line}</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <svg width={200 * k} height={150 * k} viewBox="100 130 320 240">
            <circle cx="326" cy="180" r="38" fill={SUN} />
            <path d="M115 266 C160 220 190 300 240 266 S330 220 395 290" stroke="#ffffff" strokeWidth="34" fill="none" strokeLinecap="round" />
            <path d="M140 338 C175 305 205 365 245 338 S320 305 350 338" stroke={SKY} strokeWidth="30" fill="none" strokeLinecap="round" />
          </svg>
          {/* The white "ticket" card with the name and order number. */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: 420 * k, background: "#ffffff", borderRadius: 26 * k, padding: `${22 * k}px 0`, marginTop: 30 * k }}>
            {name && <div style={{ display: "flex", color: NAVY, fontSize: (name.length > 10 ? 60 : 76) * k, fontWeight: 700, lineHeight: 1.1 }}>{name}</div>}
            <div style={{ display: "flex", color: "#3a6f9c", fontSize: 40 * small * k, fontWeight: 400, marginTop: 6 * k }}>{line}</div>
          </div>
        </div>
      )}
    </div>
  );
  const res = new ImageResponse(tree, {
    width: size,
    height: size,
    fonts: [
      { name: fonts.family, data: fonts.regular, weight: 400, style: "normal" },
      { name: fonts.family, data: fonts.bold, weight: 700, style: "normal" },
    ],
  });
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * The print file with the badge as its plate picture (replacing the slicer's, or added when
 * the slicer made none, like OrcaSlicer's command line). The G-code and settings are untouched.
 */
export async function brandPrintFile(bytes: Uint8Array, plate: number, order: { orderNumber: string; name: string; brand?: ScreenBrand }): Promise<Uint8Array> {
  const files = unzipSync(bytes);
  if (!files[`Metadata/plate_${plate}.gcode`]) return bytes;
  const [badge, badgeSmall] = await Promise.all([renderBadge(order), renderBadge({ ...order, size: 128 })]);
  const pictures: Record<string, Uint8Array> = { [`Metadata/plate_${plate}.png`]: badge, [`Metadata/plate_${plate}_small.png`]: badgeSmall };
  if (files[`Metadata/plate_no_light_${plate}.png`]) pictures[`Metadata/plate_no_light_${plate}.png`] = badge;
  const out: Zippable = {};
  for (const [n, data] of Object.entries({ ...files, ...pictures })) {
    // Pictures are already compressed; G-code shrinks a lot.
    out[n] = [data, { level: n.endsWith(".png") ? 0 : 6 }];
  }
  return zipSync(out);
}
