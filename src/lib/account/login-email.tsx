import "server-only";
import { render, toPlainText } from "@react-email/render";
import { LoginCode } from "@/emails/LoginCode";
import { emailCopy } from "@/lib/email/copy/server";
import { loginCodeEmail } from "@/lib/email/copy/defs/customers";
import { getMailer, type OutgoingEmail } from "@/lib/email/transport";
import { CODE_MINUTES } from "./auth";

/** The sign-in (or new-email) code email. */
export async function buildLoginEmail(email: string, code: string, opts: { change?: boolean } = {}): Promise<OutgoingEmail> {
  const copy = await emailCopy(loginCodeEmail, { code, minutes: CODE_MINUTES });
  const html = await render(<LoginCode code={code} change={opts.change} copy={copy} />);
  return { to: email, subject: opts.change ? copy.subjectChange : copy.subject, html, text: toPlainText(html) };
}

/** Sends the sign-in code straight away (not queued, so it's never stored in plain text). */
export async function sendLoginCode(email: string, code: string, opts: { change?: boolean } = {}) {
  await getMailer().send(await buildLoginEmail(email, code, opts), `login-${new Date().getTime()}`);
}
