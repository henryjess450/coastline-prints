import { notFound } from "next/navigation";
import { AskPreview, LoaderPreview, MatchPreview } from "./LoaderPreview";

export const metadata = { title: "Print page loading", robots: { index: false } };

/** DEV ONLY: the Benchy loading screen, played with made-up progress, and each step on its own. 404 in production. */
export default async function Page({ searchParams }: { searchParams: Promise<{ match?: string; ask?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const q = await searchParams;
  if (q.ask !== undefined) return <AskPreview />;
  return q.match !== undefined ? <MatchPreview /> : <LoaderPreview />;
}
