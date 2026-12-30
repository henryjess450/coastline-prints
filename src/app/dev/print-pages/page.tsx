import { notFound } from "next/navigation";
import { LoaderPreview, MatchPreview } from "./LoaderPreview";

export const metadata = { title: "Print page loading", robots: { index: false } };

/** DEV ONLY: the Benchy loading screen, played with made-up progress, and each step on its own. 404 in production. */
export default async function Page({ searchParams }: { searchParams: Promise<{ match?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  return (await searchParams).match !== undefined ? <MatchPreview /> : <LoaderPreview />;
}
