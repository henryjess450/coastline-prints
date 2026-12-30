import "server-only";
import { render, toPlainText } from "@react-email/render";
import { PrintProblem } from "@/emails/PrintApproval";
import { colourInEmail, printStartedEmail, printWatchEmail } from "@/lib/email/copy/defs/printers";
import { emailCopy } from "@/lib/email/copy/server";
import { appUrl } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { db } from "@/lib/db";
import { watchPath } from "./watch";

/**
 * The status page link, to the address on the print page: they asked for it, or (`started`) their queued
 * print just began. Null if the address is gone, or it isn't printing any more.
 */
export async function buildWatchEmail(jobId: string, started = false): Promise<OutgoingEmail | null> {
  const job = await db.machineJob.findUnique({ where: { id: jobId } });
  const page = job?.pageId ? await db.printPage.findUnique({ where: { id: job.pageId } }) : null;
  if (!job || !page?.active || !page.email || (started && job.status !== "PRINTING")) return null;
  return renderWatchEmail({ to: page.email, name: page.name, title: job.title.replace(`${page.name}: `, ""), url: appUrl() + watchPath(job.id), started });
}

/** "Your colour is in", to whoever asked. Null if they have no address, or the page is off. */
export async function buildColourInEmail(requestId: string): Promise<OutgoingEmail | null> {
  const r = await db.colourRequest.findUnique({ where: { id: requestId } });
  const page = r?.status === "DONE" ? await db.printPage.findUnique({ where: { id: r.pageId } }) : null;
  return r && page?.active && page.email ? renderColourInEmail({ to: page.email, name: page.name, colour: r.name, url: `${appUrl()}/for/${page.slug}` }) : null;
}

export async function renderColourInEmail(i: { to: string; name: string; colour: string; url: string }): Promise<OutgoingEmail> {
  const copy = await emailCopy(colourInEmail, { name: i.name, colour: i.colour });
  const html = await render(<PrintProblem adminHref={i.url} subject={copy.subject} heading={copy.heading} body={copy.body} button={copy.button} footerNote="You asked for this colour on your print page." />);
  return { to: i.to, subject: copy.subject, html, text: toPlainText(html) };
}

export async function renderWatchEmail(i: { to: string; name: string; title: string; url: string; started?: boolean }): Promise<OutgoingEmail> {
  const copy = await emailCopy(i.started ? printStartedEmail : printWatchEmail, { name: i.name, title: i.title });
  const html = await render(<PrintProblem adminHref={i.url} subject={copy.subject} heading={copy.heading} body={copy.body} button={copy.button} footerNote={i.started ? "You sent this print from your print page." : "You asked for this on your print page."} />);
  return { to: i.to, subject: copy.subject, html, text: toPlainText(html) };
}
