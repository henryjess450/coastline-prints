import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { PrintPageApp } from "@/components/pages/PrintPageApp";
import { openPage, pageCookie, validPageSession } from "@/lib/pages/auth";

// Private: nothing on the site links here, and it isn't named in robots.txt either.
export const metadata: Metadata = { title: { absolute: "Your prints" }, description: null, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** A print page you gave someone (Admin > Print pages). */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const page = await openPage((await params).slug);
  if (!page) notFound();
  return <PrintPageApp slug={page.slug} name={page.name} loggedIn={validPageSession(page, (await cookies()).get(pageCookie(page))?.value)} />;
}
