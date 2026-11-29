import { Section, Text } from "@react-email/components";
import { money } from "@/lib/format";
import type { Copy } from "@/lib/email/copy/types";
import type { etransferInstructionsEmail } from "@/lib/email/copy/defs/customers";
import { colors, EmailLayout, H1, Label, Paras, PillButton } from "./components/Layout";

export type EtransferEmailData = {
  customerName: string;
  amountCents: number;
  code: string;
  sendTo: string;
  /** "3:45 pm" (shop time) */
  deadline: string;
  waitUrl: string;
};

/** Sent right after an e-Transfer checkout: how to pay, in case they leave the page. */
export function EtransferInstructions({ d, copy }: { d: EtransferEmailData; copy: Copy<typeof etransferInstructionsEmail> }) {
  const row = (label: string, value: string, mono = false) => (
    <>
      <Text style={{ margin: "10px 0 0", fontSize: 12, color: colors.muted }}>{label}</Text>
      <Text style={{ margin: "2px 0 0", fontSize: 18, fontWeight: 700, color: colors.brand, fontFamily: mono ? "monospace" : undefined }}>{value}</Text>
    </>
  );
  return (
    <EmailLayout preview={copy.preview}>
      <H1>{copy.heading}</H1>
      <Paras muted text={copy.intro} />
      <Label>{copy.boxLabel}</Label>
      <Section style={{ backgroundColor: colors.brandSoft, borderRadius: 12, padding: "6px 16px 14px" }}>
        {row(copy.toLabel, d.sendTo)}
        {row(copy.amountLabel, money(d.amountCents))}
        {row(copy.messageLabel, d.code, true)}
      </Section>
      <Paras muted text={copy.deadlineLine} />
      <Section style={{ margin: "8px 0" }}>
        <PillButton href={d.waitUrl}>{copy.button}</PillButton>
      </Section>
    </EmailLayout>
  );
}
