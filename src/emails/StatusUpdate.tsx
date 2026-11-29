import { Section } from "@react-email/components";
import type { OrderEmailData } from "@/lib/email/data";
import type { Copy } from "@/lib/email/copy/types";
import type { statusUpdateEmail } from "@/lib/email/copy/defs/orders";
import { EmailLayout, H1, P, Paras, PillButton, accentFor } from "./components/Layout";

export function StatusUpdate({ d, note, copy }: { d: OrderEmailData; note?: string | null; copy: Pick<Copy<typeof statusUpdateEmail>, "subject" | "heading" | "body" | "button"> }) {
  const accent = accentFor(d.lightlab);
  return (
    <EmailLayout preview={copy.subject} brand={d.lightlab ? "lightlab" : "coastline"}>
      <H1>{copy.heading}</H1>
      <Paras muted text={copy.body} />
      {note && <P>{note}</P>}
      <Section style={{ marginTop: 8 }}>
        <PillButton accent={accent} href={d.links.status}>{copy.button}</PillButton>
      </Section>
    </EmailLayout>
  );
}
