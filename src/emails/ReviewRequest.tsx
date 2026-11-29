import { Section } from "@react-email/components";
import type { Copy } from "@/lib/email/copy/types";
import type { reviewRequestEmail } from "@/lib/email/copy/defs/customers";
import { EmailLayout, H1, Paras, PillButton } from "./components/Layout";

/** A day after pickup or delivery: one plain ask for a Google review. */
export function ReviewRequest({ shipped, reviewUrl, copy }: { shipped: boolean; reviewUrl: string; copy: Copy<typeof reviewRequestEmail> }) {
  return (
    <EmailLayout preview={copy.subject}>
      <H1>{copy.heading}</H1>
      <Paras muted text={shipped ? copy.bodyShipped : copy.body} />
      <Section style={{ margin: "18px 0 8px" }}>
        <PillButton href={reviewUrl}>{copy.button}</PillButton>
      </Section>
      <Paras muted text={copy.problem} />
    </EmailLayout>
  );
}
