"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { declineJob } from "@/lib/bambu/jobs";
import { db } from "@/lib/db";
import { answerColour } from "@/lib/pages/colours";
import { saveMakerworldToken, setPagePassword } from "@/lib/pages/auth";
import { removeWishes } from "@/lib/pages/wishes";
import { testMakerworldToken } from "@/lib/pages/links";

/* Admin > Print pages. */

const PATH = "/admin/print-pages";
type Result = { ok: boolean; error?: string };
export type PageInput = { name: string; slug: string; password: string; email: string; maxPrints: string; maxPerMonth: string; active: boolean };

/** "" is no limit. */
function limit(v: string) {
  if (!v.trim()) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 100_000) throw new Error("Limits are whole numbers, or empty for no limit.");
  return n;
}

/** Makes a page (id null) or changes one. An empty password keeps the old one. */
export async function savePageAction(id: string | null, input: PageInput): Promise<Result> {
  await requireAdmin();
  try {
    const name = String(input.name).trim().slice(0, 40);
    if (!name) throw new Error("Who's it for?");
    const slug = (String(input.slug).trim() || name).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    if (!slug) throw new Error("Pick a link with letters or numbers in it.");
    const password = String(input.password).slice(0, 200);
    if (password ? password.length < 8 : !id) throw new Error("Use at least 8 characters for the password.");
    const email = String(input.email).trim().slice(0, 200);
    if (email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) throw new Error("That email address doesn't look right.");
    const taken = await db.printPage.findUnique({ where: { slug } });
    if (taken && taken.id !== id) throw new Error(`/for/${slug} is already someone's. Pick another link.`);
    const data = { name, slug, email: email || null, maxPrints: limit(String(input.maxPrints)), maxPerMonth: limit(String(input.maxPerMonth)), active: !!input.active };
    const page = id ? await db.printPage.update({ where: { id }, data }) : await db.printPage.create({ data });
    if (password) await setPagePassword(page.id, password);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That didn't work." };
  }
  revalidatePath(PATH);
  return { ok: true };
}

/** Answers a colour someone asked for: it's in the AMS, or not this time. */
export async function answerColourAction(id: string, loaded: boolean): Promise<Result> {
  await requireAdmin();
  const ok = await answerColour(id, loaded);
  revalidatePath("/admin/print-now");
  revalidatePath("/admin");
  return ok ? { ok } : { ok: false, error: "They took that one back, or it's already answered." };
}

/** Removes a page and takes its waiting prints out of the line. What it printed stays in the filament log. */
export async function deletePageAction(id: string): Promise<Result> {
  await requireAdmin();
  for (const j of await db.machineJob.findMany({ where: { pageId: id, status: { in: ["READY", "WAITING"] } }, select: { id: true } })) await declineJob(j.id);
  await db.colourRequest.deleteMany({ where: { pageId: id } });
  await removeWishes({ pageId: id });
  await db.printPage.deleteMany({ where: { id } });
  revalidatePath(PATH);
  return { ok: true };
}

export async function saveMakerworldTokenAction(raw: string): Promise<Result> {
  await requireAdmin();
  const token = String(raw).trim().replace(/^token=/, "");
  if (!/^[\w.\-~+/=]{20,4000}$/.test(token)) return { ok: false, error: "That doesn't look like the token value." };
  try {
    await testMakerworldToken(token);
  } catch {
    return { ok: false, error: "MakerWorld didn't accept that login. Copy the token again while you're logged in." };
  }
  await saveMakerworldToken(token);
  revalidatePath(PATH);
  return { ok: true };
}
