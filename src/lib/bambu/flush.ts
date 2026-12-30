/**
 * How much filament to push out when the A1 Mini changes colour, so the old one
 * doesn't smear into the new one. This is Orca's own formula (FlushVolCalc.cpp):
 * its app works these out on screen, but its command line doesn't, and falls
 * back to a small amount for every change.
 */
const NOZZLE = 92; // mm³ still in the A1 Mini's nozzle ("nozzle_volume")

const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function hsv([r, g, b]: number[]) {
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b);
  const h = !d ? 0 : v === r ? ((g - b) / d + 6) % 6 : v === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * Math.PI) / 3, s: v ? d / v : 0, v };
}

/** Cubic millimetres to go from one colour to another. */
export function flushVolume(from: string, to: string) {
  const a = parts(from), b = parts(to);
  const p = hsv(a), q = hsv(b);
  const light = (c: number[]) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
  let hue = Math.min(1.2, Math.hypot(Math.cos(p.h) * p.s * p.v - Math.cos(q.h) * q.s * q.v, Math.sin(p.h) * p.s * p.v - Math.sin(q.h) * q.s * q.v));
  const up = light(b) - light(a);
  if (up < 0) hue = Math.min(0.67 * q.v + 0.33 * p.v, hue);
  // Light over dark shows much more than dark over light.
  const l = up >= 0 ? up ** 0.7 * 560 : -up * 80;
  const h = 230 * hue;
  return Math.round(Math.max(60, Math.sqrt(h * h + l * l + h * l)) + NOZZLE);
}

/** The table Orca wants: a row for each "from", a column for each "to". */
export const flushTable = (colours: string[]) => colours.flatMap((from, i) => colours.map((to, j) => String(i === j ? 0 : flushVolume(from, to))));
