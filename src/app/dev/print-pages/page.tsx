import { notFound } from "next/navigation";
import { LoaderPreview } from "./LoaderPreview";

export const metadata = { title: "Print page loading", robots: { index: false } };

/** DEV ONLY: the Benchy loading screen, played with made-up progress, and each step on its own. 404 in production. */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  return <LoaderPreview />;
}
