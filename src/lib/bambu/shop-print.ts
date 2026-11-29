import "server-only";
import { lightlab } from "@config/lightlab";
import type { ShopVariant } from "@/lib/shop/types";
import type { Slot } from "@/components/admin/printing/JobStarter";

/*
 * LightLab orders that print themselves. When a made-to-order LightLab product
 * has a sliced print file (.gcode.3mf) in its files, a paid order sends that
 * file to the printer without asking you, as long as the customer's colour is
 * loaded in the AMS. The normal checks still apply before it starts: the
 * camera has to see an empty plate, and it has to finish before the cutoff.
 * Anything else (colour not loaded, no file, several files and none named for
 * the option) falls back to the "print this?" email.
 */

export const SHOP_PRINTER_ID = lightlab.id;

/** How close a loaded spool's colour must be to count as "the customer's colour" (0-441, RGB distance). */
const SAME_COLOUR = 60;

type File = { fileName: string; storageKey: string };

/** The product's print file for this option: the only .gcode.3mf, or the one whose name has the option's name in it. */
export function pickPrintFile(files: File[], variantName: string | null): File | null {
  const sliced = files.filter((f) => /\.gcode\.3mf$/i.test(f.fileName));
  if (sliced.length <= 1) return sliced[0] ?? null;
  const want = (variantName ?? "").toLowerCase().trim();
  if (!want) return null;
  const named = sliced.filter((f) => f.fileName.toLowerCase().includes(want));
  return named.length === 1 ? named[0] : null;
}

/** Made to order (no stock count) for this option, so it should be printed rather than taken off the shelf. */
export function madeToOrder(product: { stock: number | null; variants: string }, variantId: string | null) {
  const variant = variantId ? (JSON.parse(product.variants) as ShopVariant[]).find((v) => v.id === variantId) : null;
  return variant ? variant.stock == null && product.stock == null : product.stock == null;
}

const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
const distance = (a: string, b: string) => Math.sqrt(rgb(a).reduce((d, v, i) => d + (v - rgb(b)[i]) ** 2, 0));
const sameMaterial = (a: string, b: string) => a.toUpperCase().slice(0, 3) === b.toUpperCase().slice(0, 3);

/**
 * An AMS slot for each filament in the file, using the customer's colour for a
 * one-colour file (the option's swatch) and the file's own colours otherwise.
 * Null when any colour isn't loaded, with the reason.
 */
export function matchSpools(filaments: { id: number; type: string; color: string }[], slots: Slot[], customerHex: string | null): { mapping: number[] } | { missing: string } {
  const loaded = slots.filter((s) => !s.empty && s.color);
  if (!loaded.length) return { missing: "The printer isn't reporting its AMS right now." };
  const list = filaments.length ? filaments : [{ id: 1, type: "PLA", color: customerHex ?? "#888888" }];
  const mapping: number[] = [];
  for (const f of list) {
    const want = list.length === 1 && customerHex ? customerHex : f.color;
    const best = loaded
      .filter((s) => sameMaterial(s.type, f.type))
      .map((s) => ({ s, d: distance(s.color!, want) }))
      .sort((a, b) => a.d - b.d)[0];
    if (!best || best.d > SAME_COLOUR) return { missing: `${f.type} in ${want} isn't loaded in the AMS.` };
    mapping[f.id - 1] = best.s.index;
  }
  for (let i = 0; i < mapping.length; i++) mapping[i] ??= mapping.find((m) => m != null) ?? 0;
  return { mapping };
}
