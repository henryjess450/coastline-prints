import { PrintPagesPanel } from "@/components/admin/printing/PrintPagesPanel";
import { requireAdmin } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/email/data";
import { makerworldLogin } from "@/lib/pages/auth";
import { usage } from "@/lib/pages/limits";

export const metadata = { title: "Print pages" };
export const dynamic = "force-dynamic";

/** Private pages you give people so they can print, with limits, and what each has used. */
export default async function PrintPagesPage() {
  await requireAdmin();
  const [pages, login] = await Promise.all([db.printPage.findMany({ orderBy: { createdAt: "asc" } }), makerworldLogin()]);
  const rows = await Promise.all(pages.map(async (p) => ({ id: p.id, slug: p.slug, name: p.name, email: p.email, active: p.active, hasPassword: !!p.hash, url: `${appUrl()}/for/${p.slug}`, used: await usage(p) })));
  return <PrintPagesPanel pages={rows} makerworld={login ? { savedAt: login.savedAt } : null} />;
}
