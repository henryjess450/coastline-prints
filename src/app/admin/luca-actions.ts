"use server";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/auth";
import { saveMakerworldToken, setLucaPassword } from "@/lib/luca/auth";
import { testMakerworldToken } from "@/lib/luca/links";

/* Admin > Print now > Luca's page. */

export async function saveLucaPasswordAction(password: string) {
  await requireAdmin();
  try {
    await setLucaPassword(String(password).slice(0, 200));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "That didn't work." };
  }
  revalidatePath("/admin/print-now");
  return { ok: true };
}

export async function saveMakerworldTokenAction(raw: string) {
  await requireAdmin();
  const token = String(raw).trim().replace(/^token=/, "");
  if (!/^[\w.\-~+/=]{20,4000}$/.test(token)) return { ok: false, error: "That doesn't look like the token value." };
  try {
    await testMakerworldToken(token);
  } catch {
    return { ok: false, error: "MakerWorld didn't accept that login. Copy the token again while you're logged in." };
  }
  await saveMakerworldToken(token);
  revalidatePath("/admin/print-now");
  return { ok: true };
}
