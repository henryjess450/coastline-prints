import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { ALL_EMAILS, GROUP_ORDER } from "@/lib/email/copy/catalog";
import { getCopyOverrides } from "@/lib/email/copy/server";

export const metadata = { title: "Emails" };

/** Every email the site sends, grouped, with the ones you've reworded marked. */
export default async function EmailsPage() {
  await requireAdmin();
  const edits = await getCopyOverrides();
  return (
    <div className="space-y-8">
      <header>
        <h1 className="text-2xl font-semibold">Emails</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted">Every email the site sends. Open one to change its subject and wording, see it live, and send yourself a test. Prices, items and addresses fill themselves in.</p>
      </header>
      {GROUP_ORDER.map((group) => {
        const list = ALL_EMAILS.filter((e) => e.group === group);
        if (!list.length) return null;
        return (
          <section key={group}>
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">{group}</h2>
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
              {list.map((e) => {
                const edited = Object.keys(edits[e.key] ?? {}).length;
                return (
                  <li key={e.key}>
                    <Link href={`/admin/emails/${e.key}`} className="flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-elev">
                      <div className="min-w-0">
                        <div className="font-medium">{e.name}</div>
                        <div className="truncate text-sm text-muted">
                          To {e.to.toLowerCase() === "you" ? "you" : e.to.toLowerCase()} · {e.when}
                        </div>
                      </div>
                      {edited > 0 && <span className="shrink-0 rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-text">Edited</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
