/**
 * Writes a multicolour model as a clean 3MF with its colours renumbered, for
 * the slicer's command line. Painted colours and per-part filaments are kept
 * as they are in the file; only the numbers change, so two colours can share a
 * spool and unused ones don't count. Everything else in the original project
 * (its printer, settings, other plates) is left behind.
 */
import { strToU8, zipSync } from "fflate";
import { parse3mf, type Part3mf } from "./threemf";

/** Parts that get printed or cut away. The rest (modifiers, support painting volumes) need settings we don't carry over. */
const KEEP = ["normal_part", "negative_part"];

/** Rewrites the filament numbers in one triangle's paint code (see decodePaint). 0 means "the part's own". */
export function mapPaint(code: string, to: (state: number) => number): string {
  const nib = [...code].reverse().map((c) => parseInt(c, 16));
  if (nib.some(Number.isNaN)) return code;
  const out: number[] = [];
  for (let i = 0; i < nib.length; ) {
    const n = nib[i++];
    if (n & 0b11) {
      out.push(n); // split: its pieces follow
      continue;
    }
    let state = n >> 2;
    if (state === 3) {
      let x = nib[i++] ?? 0;
      while (x === 15) {
        state += 15;
        x = nib[i++] ?? 0;
      }
      state += x;
    }
    let s = state ? to(state) : 0;
    if (s < 3) out.push(s << 2);
    else {
      out.push(0b1100);
      for (s -= 3; s >= 15; s -= 15) out.push(15);
      out.push(s);
    }
  }
  return out.reverse().map((x) => x.toString(16).toUpperCase()).join("");
}

/** The filament numbers you can see on the printed parts (cut-away parts and modifiers don't count). */
export function coloursUsed(parts: Part3mf[]): number[] {
  const used = new Set<number>();
  for (const p of parts) {
    if (p.kind !== "normal_part") continue;
    for (const code of p.paint) {
      if (!code) used.add(p.filament);
      else
        mapPaint(code, (s) => {
          used.add(s);
          return s;
        });
    }
  }
  return [...used].sort((a, b) => a - b);
}

const xml = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n: number) => String(Math.round(n * 1e6) / 1e6);

/** The corners of the box around the printed parts, at full size. */
function bounds(parts: Part3mf[]) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { vertices: v, transform: m } of parts.filter((p) => p.kind === "normal_part"))
    for (let i = 0; i < v.length; i += 3)
      for (let a = 0; a < 3; a++) {
        const x = v[i] * m[a] + v[i + 1] * m[3 + a] + v[i + 2] * m[6 + a] + m[9 + a];
        if (x < lo[a]) lo[a] = x;
        if (x > hi[a]) hi[a] = x;
      }
  return { lo, hi };
}

/** `centre` is where the middle goes on the plate (mm). `to` maps the file's filament numbers to the new ones (from 1). `scale` is 1 for full size. */
export function recolour(parts: Part3mf[], to: (filament: number) => number, scale: number, name: string, centre = 90): Uint8Array {
  const keep = parts.filter((p) => KEEP.includes(p.kind));
  // Slicers keep a 3MF where it says it is: put it in the middle, standing on the plate.
  const { lo, hi } = bounds(keep);
  const at = [centre - ((lo[0] + hi[0]) / 2) * scale, centre - ((lo[1] + hi[1]) / 2) * scale, -lo[2] * scale];
  const ids = new Map<Uint32Array, number>();
  const meshes: string[] = [];
  const items = [...new Set(keep.map((p) => p.item))];
  let next = 1;
  const partIds = keep.map((p) => {
    const have = ids.get(p.triangles);
    // The same mesh twice in one thing still needs its own number: that's how the settings name parts.
    if (have && !keep.some((q) => q !== p && q.item === p.item && q.triangles === p.triangles)) return have;
    const id = next++;
    ids.set(p.triangles, id);
    const v: string[] = [];
    for (let i = 0; i < p.vertices.length; i += 3) v.push(`<vertex x="${num(p.vertices[i])}" y="${num(p.vertices[i + 1])}" z="${num(p.vertices[i + 2])}"/>`);
    const t: string[] = [];
    for (let i = 0; i < p.triangles.length; i += 3) {
      const code = p.paint[i / 3];
      t.push(`<triangle v1="${p.triangles[i]}" v2="${p.triangles[i + 1]}" v3="${p.triangles[i + 2]}"${code ? ` paint_color="${mapPaint(code, to)}"` : ""}/>`);
    }
    meshes.push(`<object id="${id}" type="model"><mesh><vertices>${v.join("")}</vertices><triangles>${t.join("")}</triangles></mesh></object>`);
    return id;
  });
  const objects: string[] = [], config: string[] = [], build: string[] = [];
  for (const item of items) {
    const id = next++;
    const mine = keep.map((p, i) => ({ p, id: partIds[i] })).filter((x) => x.p.item === item);
    objects.push(`<object id="${id}" type="model"><components>${mine.map((x) => `<component objectid="${x.id}" transform="${x.p.transform.map((n) => num(n * scale)).join(" ")}"/>`).join("")}</components></object>`);
    build.push(`<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${at.map(num).join(" ")}" printable="1"/>`);
    const meta = (k: string, v: string | number) => `<metadata key="${k}" value="${v}"/>`;
    config.push(`<object id="${id}">${meta("name", xml(name))}${meta("extruder", to(mine[0].p.filament))}${mine.map((x) => `<part id="${x.id}" subtype="${x.p.kind}">${meta("name", `part ${x.id}`)}${meta("extruder", to(x.p.filament))}</part>`).join("")}</object>`);
  }
  const model = `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"><metadata name="Application">BambuStudio-02.00.00.00</metadata><metadata name="BambuStudio:3mfVersion">1</metadata><resources>${meshes.join("")}${objects.join("")}</resources><build>${build.join("")}</build></model>`;
  return zipSync(
    {
      "[Content_Types].xml": strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
      "_rels/.rels": strToU8('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
      "3D/3dmodel.model": strToU8(model),
      "Metadata/model_settings.config": strToU8(`<?xml version="1.0" encoding="UTF-8"?>\n<config>${config.join("")}</config>`),
    },
    { level: 1 },
  );
}

/** Does any of these plates (or the first few) show more than one colour? */
export function multicolour(bytes: Uint8Array, plates = [1, 2, 3, 4, 5, 6]) {
  return plates.some((n) => {
    try {
      return coloursUsed(parse3mf(bytes, n).parts).length > 1;
    } catch {
      return false;
    }
  });
}
