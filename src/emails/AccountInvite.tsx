import { Text } from "@react-email/components";
import type { Copy } from "@/lib/email/copy/types";
import type { accountInviteEmail } from "@/lib/email/copy/defs/customers";
import { colors, EmailLayout, H1, P, Paras, PillButton } from "./components/Layout";

/** The owner set up an account for them: how to sign in, and what it's for. */
export function AccountInvite({ name, signInUrl, note, copy }: { name: string | null; signInUrl: string; note?: string | null; copy: Copy<typeof accountInviteEmail> }) {
  return (
    <EmailLayout preview={copy.subject} footerNote={copy.footer}>
      <H1>{name ? copy.heading : copy.headingNoName}</H1>
      {note && <P>{note}</P>}
      <Paras text={copy.body} />
      <PillButton href={signInUrl}>{copy.button}</PillButton>
      <Text style={{ margin: "18px 0 0", fontSize: 13, color: colors.faint }}>{copy.orGoTo}</Text>
    </EmailLayout>
  );
}
