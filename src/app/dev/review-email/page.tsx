import { notFound } from "next/navigation";
import { renderReviewEmail } from "@/lib/reviews";

export const metadata = { title: "Review email preview", robots: { index: false } };

/** DEV ONLY: the "how did your print turn out?" email with sample details. 404 in production. */
export default async function Page() {
  if (process.env.NODE_ENV === "production") notFound();
  const { html } = await renderReviewEmail({ to: "sam@example.com", customerName: "Sam", orderNumber: "CP-1042", shipped: false }, "https://g.page/r/example/review");
  return <iframe title="Review email" srcDoc={html} className="mx-auto mt-6 block h-[44rem] w-full max-w-2xl rounded-2xl border border-line bg-white" />;
}
