import { decodePaint, type Parsed3mf } from "@/lib/model/threemf";

/*
 * The model as a small mesh for the print page's 3D preview: whole numbers
 * instead of decimals, and fewer triangles when there are too many for a phone.
 */

/** `mm` is its size at 100%. Each part is one of the file's colours: base64 Uint16 x, y, z, where 65535 is the longest side. */
export type PreviewMesh = { mm: [number, number, number]; parts: { n: number; at: string }[] };

type V3 = [number, number, number];
const MOST = 100_000;

/** The printed parts only, by colour (cut-away parts and modifiers aren't things you'd see). */
function byColour(project: Parsed3mf) {
  const out = new Map<number, number[]>();
  const add = (n: number, ...corners: V3[]) => {
    let list = out.get(n);
    if (!list) out.set(n, (list = []));
    for (const c of corners) list.push(c[0], c[1], c[2]);
  };
  for (const p of project.parts) {
    if (p.kind !== "normal_part") continue;
    const { vertices: v, triangles: t, transform: m } = p;
    const at = (k: number): V3 => {
      const i = t[k] * 3;
      return [0, 1, 2].map((a) => v[i] * m[a] + v[i + 1] * m[3 + a] + v[i + 2] * m[6 + a] + m[9 + a]) as V3;
    };
    for (let k = 0; k < t.length; k += 3) {
      const [a, b, c] = [at(k), at(k + 1), at(k + 2)];
      const code = p.paint[k / 3];
      if (code) decodePaint(code, a, b, c, (x, y, z, state) => add(state || p.filament, x, y, z));
      else add(p.filament, a, b, c);
    }
  }
  return out;
}

export function previewMesh(model: Parsed3mf | Float32Array, most = MOST): PreviewMesh {
  const groups: Map<number, ArrayLike<number>> = model instanceof Float32Array ? new Map([[1, model]]) : byColour(model);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let count = 0;
  for (const p of groups.values()) {
    count += p.length / 9;
    for (let i = 0; i < p.length; i++) {
      if (p[i] < lo[i % 3]) lo[i % 3] = p[i];
      if (p[i] > hi[i % 3]) hi[i % 3] = p[i];
    }
  }
  const mm = [0, 1, 2].map((a) => hi[a] - lo[a]) as V3;
  const side = Math.max(...mm, 1e-6);
  // Too many triangles: move corners onto a coarser and coarser grid, which squashes the small ones flat, and drop those.
  const steps = count > most ? [800, 500, 320, 200, 130, 80] : [65535];
  let parts: { n: number; at: Uint16Array }[] = [];
  for (const grid of steps) {
    parts = [];
    let left = 0;
    for (const [n, p] of groups) {
      const at = new Uint16Array(p.length);
      let w = 0;
      for (let i = 0; i < p.length; i += 9) {
        for (let k = 0; k < 9; k++) {
          const cell = Math.round(((p[i + k] - lo[k % 3]) / side) * grid);
          at[w + k] = Math.round((cell / grid) * 65535);
        }
        const same = (a: number, b: number) => at[w + a] === at[w + b] && at[w + a + 1] === at[w + b + 1] && at[w + a + 2] === at[w + b + 2];
        if (!same(0, 3) && !same(3, 6) && !same(0, 6)) w += 9;
      }
      left += w / 9;
      if (w) parts.push({ n, at: at.slice(0, w) });
    }
    if (left <= most) break;
  }
  return { mm, parts: parts.map((x) => ({ n: x.n, at: Buffer.from(x.at.buffer, x.at.byteOffset, x.at.byteLength).toString("base64") })) };
}
