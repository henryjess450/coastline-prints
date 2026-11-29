import { Section, Text } from "@react-email/components";
import type { Copy } from "@/lib/email/copy/types";
import type { firstOrderCouponEmail } from "@/lib/email/copy/defs/customers";
import { colors, EmailLayout, H1, Label, Paras, PillButton } from "./components/Layout";
import { linked } from "./components/LinkedText";

/** Thank-you coupon after a customer's first order is picked up. */
export function FirstOrderCoupon({ number, amount, saved, orderUrl, redeemUrl, copy }: { amount: string; number: string; saved: boolean; orderUrl: string; redeemUrl: string; copy: Copy<typeof firstOrderCouponEmail> }) {
  return (
    <EmailLayout preview={copy.subject}>
      <H1>{copy.heading}</H1>
      <Paras muted text={copy.intro} />
      <Section style={{ backgroundColor: colors.brandSoft, borderRadius: 12, padding: "16px 18px", margin: "6px 0 10px" }}>
        <Text style={{ margin: 0, fontSize: 12, color: colors.muted }}>Coupon number</Text>
        <Text style={{ margin: "2px 0 12px", fontSize: 24, fontWeight: 700, letterSpacing: "0.04em", color: colors.brand, fontFamily: "'SFMono-Regular', Menlo, Consolas, monospace" }}>{number}</Text>
        <Text style={{ margin: 0, fontSize: 12, color: colors.muted }}>Value</Text>
        <Text style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: colors.brand }}>{amount} off</Text>
      </Section>
      <Text style={{ margin: "0 0 4px", fontSize: 13, color: colors.faint }}>{copy.useByLine}</Text>
      <Label>{copy.howToLabel}</Label>
      {saved ? (
        <Paras muted text={copy.saved} />
      ) : (
        <Text style={{ margin: "0 0 14px", fontSize: 15, lineHeight: "23px", color: colors.muted }}>{linked(copy.unsaved, redeemUrl.replace(/^https?:\/\//, ""), redeemUrl, { color: colors.brand })}</Text>
      )}
      <Section style={{ margin: "18px 0 4px" }}>
        <PillButton href={orderUrl}>{copy.button}</PillButton>
      </Section>
    </EmailLayout>
  );
}
