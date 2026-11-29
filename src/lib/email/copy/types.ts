/**
 * Editable email wording. Every email the site sends is described once with
 * `defineEmail`: its subject and each piece of prose are fields with a default
 * (the wording we ship) that the owner can change on Admin > Emails.
 *
 * Wording can use {placeholders}; each email lists the ones it fills in.
 * A blank line in a long field starts a new paragraph.
 *
 * Plain data only (no server code), so the admin editor can import it too.
 */

export type CopyField = {
  /** What the owner sees above the box, like "Heading". */
  label: string;
  /** The wording we ship. Shown as the placeholder and restored by Reset. */
  default: string;
  /** A big box (several lines or paragraphs) instead of one line. */
  long?: boolean;
  /** Small help under the box, like "Only used when they booked a time". */
  hint?: string;
};

export type EmailGroup = "Orders" | "LightLab" | "Gift cards" | "Accounts & rewards" | "Payments" | "Marketing" | "Printers";

export type EmailDef<F extends Record<string, CopyField> = Record<string, CopyField>> = {
  /** Stable id, saved with the owner's edits. Never rename one. */
  key: string;
  /** "Order confirmation" */
  name: string;
  group: EmailGroup;
  /** Who gets it: "Customer", "You", "Gift card recipient"... */
  to: string;
  /** When it goes out, in a sentence. */
  when: string;
  /** The {placeholders} this email fills in, with what each one is. */
  vars: Record<string, string>;
  /** Versions the preview can show, like [{ id: "lightlab", label: "LightLab order" }]. The first is the default. */
  variants?: { id: string; label: string }[];
  /** Every email has a subject; the rest are its own. */
  fields: F & { subject: CopyField };
};

export function defineEmail<const F extends Record<string, CopyField> & { subject: CopyField }>(def: EmailDef<F>): EmailDef<F> {
  return def;
}

/** The saved edits: { [emailKey]: { [field]: wording } }. Fields left out use the default. */
export type CopyOverrides = Record<string, Record<string, string>>;

export type Vars = Record<string, string | number | null | undefined>;

/** Fills in {placeholders}. Unknown ones are left as typed so a typo is visible, not silently blank. */
export function fill(text: string, vars: Vars): string {
  return text.replace(/\{(\w+)\}/g, (all, name: string) => {
    const v = vars[name];
    return v === undefined ? all : v === null ? "" : String(v);
  });
}

/** Splits a long field into paragraphs on blank lines (single line breaks stay inside a paragraph). */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export type Copy<D extends EmailDef> = { [K in keyof D["fields"]]: string };
