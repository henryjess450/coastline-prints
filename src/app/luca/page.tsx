import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Luca's page moved in with the other print pages. Goes there whatever its link is now. */
export default async function Page() {
  const page = await db.printPage.findUnique({ where: { id: "luca" } });
  if (!page?.active) notFound();
  redirect(`/for/${page.slug}`);
}
