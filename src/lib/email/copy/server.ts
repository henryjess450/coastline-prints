import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { db } from "@/lib/db";
import { fill, type Copy, type CopyOverrides, type EmailDef, type Vars } from "./types";

const KEY = "email-copy";

/** Draft wording for the admin preview: used instead of the saved edits while rendering one preview. */
const draft = new AsyncLocalStorage<{ key: string; fields: Record<string, string> }>();

export async function getCopyOverrides(): Promise<CopyOverrides> {
  const row = await db.setting.findUnique({ where: { key: KEY } }).catch(() => null);
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.value) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as CopyOverrides) : {};
  } catch {
    return {};
  }
}

/**
 * Saves one email's wording. Fields that match the default (or are blank)
 * are dropped, so improving a default later reaches emails nobody edited.
 */
export async function saveEmailCopy(def: EmailDef, fields: Record<string, string>) {
  const all = await getCopyOverrides();
  const keep: Record<string, string> = {};
  for (const [name, field] of Object.entries(def.fields)) {
    const v = (fields[name] ?? "").replace(/\r\n/g, "\n");
    if (v.trim() && v.trim() !== field.default.trim()) keep[name] = v;
  }
  if (Object.keys(keep).length) all[def.key] = keep;
  else delete all[def.key];
  const value = JSON.stringify(all);
  await db.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}

/**
 * The wording for one email, placeholders filled in: the owner's edits where
 * there are any, our defaults everywhere else. Call it inside the email's
 * builder and pass the result to the component as a prop (emails render on
 * the server, so no React context).
 */
export async function emailCopy<D extends EmailDef>(def: D, vars: Vars): Promise<Copy<D>> {
  const preview = draft.getStore();
  const saved = preview?.key === def.key ? preview.fields : ((await getCopyOverrides())[def.key] ?? {});
  const out: Record<string, string> = {};
  for (const [name, field] of Object.entries(def.fields)) {
    const text = saved[name]?.trim() ? saved[name] : field.default;
    out[name] = fill(text, vars);
  }
  return out as Copy<D>;
}

/** Runs `fn` (an email builder) with draft wording for one email, for the live preview. */
export function withDraftCopy<T>(key: string, fields: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  return draft.run({ key, fields }, fn);
}
