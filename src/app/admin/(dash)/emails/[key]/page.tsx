import Link from "next/link";
import { notFound } from "next/navigation";
import { EmailEditor } from "@/components/admin/emails/EmailEditor";
import { requireAdmin } from "@/lib/admin/auth";
import { findEmail } from "@/lib/email/copy/catalog";
import { getCopyOverrides } from "@/lib/email/copy/server";

export const metadata = { title: "Edit email" };

export default async function EditEmailPage({ params }: { params: Promise<{ key: string }> }) {
  await requireAdmin();
  const { key } = await params;
  const def = findEmail(key);
  if (!def) notFound();
  const saved = (await getCopyOverrides())[key] ?? {};
  return (
    <div className="space-y-4">
      <Link href="/admin/emails" className="text-sm text-muted hover:text-fg">
        ← All emails
      </Link>
      <EmailEditor def={def} saved={saved} />
    </div>
  );
}
