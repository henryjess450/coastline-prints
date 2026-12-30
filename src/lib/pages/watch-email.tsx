import "server-only";
import { render, toPlainText } from "@react-email/render";
import { PrintProblem } from "@/emails/PrintApproval";
import { printWatchEmail } from "@/lib/email/copy/defs/printers";
import { emailCopy } from "@/lib/email/copy/server";
import { appUrl } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { db } from "@/lib/db";
import { watchPath } from "./watch";

/** The status page link, to the address on the print page. Null if the print or address is gone. */
export async function buildWatchEmail(jobId: string): Promise<OutgoingEmail | null> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  const page = job?.pageId ? await db.printPage.findUnique({ where: { id: job.pageId } }) : null;
  if (!job || !page?.active || !page.email) return null;
  return renderWatchEmail({ to: page.email, name: page.name, title: job.title.replace(`${page.name}: `, ""), url: appUrl() + watchPath(job.id) });
}

export async function renderWatchEmail(i: { to: string; name: string; title: string; url: string }): Promise<OutgoingEmail> {
  const copy = await emailCopy(printWatchEmail, { name: i.name, title: i.title });
  const html = await render(<PrintProblem adminHref={i.url} subject={copy.subject} heading={copy.heading} body={copy.body} button={copy.button} footerNote="You asked for this on your print page." />);
  return { to: i.to, subject: copy.subject, html, text: toPlainText(html) };
}
