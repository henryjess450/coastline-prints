import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LucaApp } from "@/components/luca/LucaApp";
import { LUCA_COOKIE, validLucaSession } from "@/lib/luca/auth";

// Private: nothing on the site links here, and it isn't named in robots.txt either.
export const metadata: Metadata = { title: { absolute: "Luca's printer" }, description: null, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function LucaPage() {
  return <LucaApp loggedIn={await validLucaSession((await cookies()).get(LUCA_COOKIE)?.value)} />;
}
