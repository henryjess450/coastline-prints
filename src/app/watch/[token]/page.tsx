import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintWatch } from "@/components/pages/PrintWatch";
import w from "@/components/pages/print-watch.module.css";
import { viewWatch } from "@/lib/pages/watch";

export const metadata: Metadata = { title: { absolute: "Your print" }, description: null, robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** One print's status page, from the "Email me with a status page" link. */
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const first = await viewWatch(token);
  if (!first) notFound();
  return (
    <div className={w.shell}>
      <PrintWatch token={token} first={first} />
    </div>
  );
}
