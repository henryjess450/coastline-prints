"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { logError } from "@/lib/api";
import { findEmail } from "@/lib/email/copy/catalog";
import { PREVIEWS } from "@/lib/email/copy/previews";
import { saveEmailCopy, withDraftCopy } from "@/lib/email/copy/server";
import { getMailer } from "@/lib/email/transport";
import { privateSite } from "@config/private.server";

/* Admin > Emails: preview, save, reset and test-send an email's wording. */

type Fields = Record<string, string>;
export type PreviewResult = { ok: true; to: string; subject: string; html: string } | { ok: false; error: string };

async function render(key: string, variant: string | undefined, fields: Fields | null) {
  const def = findEmail(key);
  const build = PREVIEWS[key];
  if (!def || !build) throw new Error("That email can't be previewed yet.");
  const email = fields ? await withDraftCopy(key, fields, () => build(variant)) : await build(variant);
  // Inline pictures become data URIs so the preview shows them.
  let html = email.html;
  for (const a of email.attachments ?? []) if (a.cid) html = html.replaceAll(`cid:${a.cid}`, `data:${a.contentType};base64,${a.content.toString("base64")}`);
  return { ...email, html };
}

/** Renders the email with the wording typed so far (not saved) and made-up data. */
export async function previewEmailAction(key: string, variant: string | undefined, fields: Fields): Promise<PreviewResult> {
  await requireAdmin();
  try {
    const e = await render(key, variant, fields);
    return { ok: true, to: e.to, subject: e.subject, html: e.html };
  } catch (err) {
    logError("emails:preview", err);
    return { ok: false, error: err instanceof Error ? err.message : "Preview failed." };
  }
}

export async function saveEmailAction(key: string, fields: Fields): Promise<{ ok: boolean; error?: string }> {
  await requireAdmin();
  const def = findEmail(key);
  if (!def) return { ok: false, error: "Unknown email." };
  if (!fields.subject?.trim() && !def.fields.subject.default) return { ok: false, error: "The subject can't be empty." };
  await saveEmailCopy(def, fields);
  revalidatePath("/admin/emails");
  return { ok: true };
}

/** Back to the wording we ship. */
export async function resetEmailAction(key: string): Promise<{ ok: boolean }> {
  await requireAdmin();
  const def = findEmail(key);
  if (!def) return { ok: false };
  await saveEmailCopy(def, {});
  revalidatePath("/admin/emails");
  return { ok: true };
}

/** Sends the preview (made-up data, the wording typed so far) to the owner's inbox only. */
export async function sendTestEmailAction(key: string, variant: string | undefined, fields: Fields): Promise<{ ok: boolean; message?: string; error?: string }> {
  await requireAdmin();
  try {
    const e = await render(key, variant, fields);
    const mailer = getMailer();
    await mailer.send({ to: privateSite.ownerEmail, subject: `[Test] ${e.subject}`, html: e.html, text: e.text }, `test-${key}-${Date.now()}`);
    return { ok: true, message: mailer.mode === "preview" ? "Saved as a preview file (email is off on this computer)." : `Sent to ${privateSite.ownerEmail}.` };
  } catch (err) {
    logError("emails:test", err);
    return { ok: false, error: err instanceof Error ? err.message : "Couldn't send." };
  }
}
