import { Img, Section, Text } from "@react-email/components";
import type { GiftData } from "@/lib/giftcards/server";
import type { Copy } from "@/lib/email/copy/types";
import type { giftBuyerEmail, giftOwnerEmail, giftRecipientEmail } from "@/lib/email/copy/defs/customers";
import { colors, EmailLayout, H1, Label, Paras, PillButton } from "./components/Layout";
import { linked } from "./components/LinkedText";

/** The card details in big, copyable type, next to the card picture. */
function CardDetails({ g }: { g: GiftData }) {
  const big = { margin: "2px 0 12px", fontSize: 22, fontWeight: 700, letterSpacing: "0.04em", color: colors.brand, fontFamily: "'SFMono-Regular', Menlo, Consolas, monospace" } as const;
  return (
    <Section style={{ backgroundColor: colors.brandSoft, borderRadius: 12, padding: "16px 18px", margin: "6px 0 10px" }}>
      <Text style={{ margin: 0, fontSize: 12, color: colors.muted }}>Card number</Text>
      <Text style={big}>{g.number}</Text>
      <Text style={{ margin: 0, fontSize: 12, color: colors.muted }}>PIN</Text>
      <Text style={big}>{g.pin}</Text>
      <Text style={{ margin: 0, fontSize: 12, color: colors.muted }}>Amount</Text>
      <Text style={{ ...big, margin: "2px 0 0" }}>{g.amount}</Text>
    </Section>
  );
}

const muted = { margin: "0 0 14px", fontSize: 15, lineHeight: "23px", color: colors.muted };

/** To the loved one, at 9 am on the chosen day (or straight away). The button opens the gift on the site. */
export function GiftCardRecipient({ g, orderUrl, redeemUrl, copy }: { g: GiftData; orderUrl: string; redeemUrl: string; copy: Copy<typeof giftRecipientEmail> }) {
  const holiday = g.design === "holiday";
  return (
    <EmailLayout preview={holiday ? copy.previewHoliday : copy.preview}>
      <H1>{holiday ? copy.headingHoliday : copy.heading}</H1>
      <Paras muted text={copy.intro} />
      {g.revealUrl && (
        <Section style={{ margin: "6px 0 18px" }}>
          <PillButton href={g.revealUrl}>{holiday ? copy.openButtonHoliday : copy.openButton}</PillButton>
        </Section>
      )}
      {g.message && (
        <Section style={{ borderLeft: `4px solid ${colors.brand}`, padding: "4px 0 4px 16px", margin: "8px 0 18px" }}>
          <Text style={{ margin: 0, fontSize: 16, lineHeight: "24px", color: colors.text, whiteSpace: "pre-wrap" }}>{g.message}</Text>
          <Text style={{ margin: "8px 0 0", fontSize: 14, color: colors.muted }}>{g.buyerName}</Text>
        </Section>
      )}
      {/* A holiday gift is a surprise: the card picture waits on the "open your present" page. */}
      {!holiday && <Img src="cid:giftcard" alt={`Gift card, ${g.amount}`} width={525} style={{ display: "block", width: "100%", maxWidth: 525, height: "auto", borderRadius: 24, margin: "8px 0 14px" }} />}
      {holiday && <Label>{copy.detailsLabelHoliday}</Label>}
      <CardDetails g={g} />
      <Label>{copy.howToLabel}</Label>
      <Paras muted text={copy.howTo} />
      <Text style={muted}>{linked(copy.tip, redeemUrl.replace(/^https?:\/\//, ""), redeemUrl, { color: colors.brand })}</Text>
      <Section style={{ margin: "18px 0 4px" }}>
        <PillButton href={orderUrl}>{copy.button}</PillButton>
      </Section>
    </EmailLayout>
  );
}

/** Receipt for the person who bought it, with a copy of the card. */
export function GiftCardBuyer({ g, when, copy }: { g: GiftData; when: string | null; copy: Copy<typeof giftBuyerEmail> }) {
  return (
    <EmailLayout preview={when ? copy.preview : copy.previewNow}>
      <H1>{when ? copy.heading : copy.headingNow}</H1>
      <Paras muted text={when ? copy.intro : copy.introNow} />
      <Label>{copy.receiptLabel}</Label>
      <Text style={{ margin: "0 0 4px", fontSize: 14 }}>{copy.receiptLine}</Text>
      {g.bonus && <Text style={{ margin: "0 0 4px", fontSize: 14, color: colors.muted }}>{copy.bonusLine}</Text>}
      {g.card && <Text style={{ margin: "0 0 4px", fontSize: 14, color: colors.muted }}>{copy.paidWith}</Text>}
      {g.receiptUrl && (
        <Text style={{ margin: "0 0 4px", fontSize: 14 }}>
          <a href={g.receiptUrl} style={{ color: colors.brand }}>
            {copy.squareReceipt}
          </a>
        </Text>
      )}
      <Label>{copy.copyLabel}</Label>
      <Paras muted text={copy.copyNote} />
      <Img src="cid:giftcard" alt={`Gift card, ${g.amount}`} width={525} style={{ display: "block", width: "100%", maxWidth: 525, height: "auto", borderRadius: 24, margin: "8px 0 14px" }} />
      <CardDetails g={g} />
    </EmailLayout>
  );
}

/** Heads-up for the shop. */
export function GiftCardOwner({ g, when, copy }: { g: GiftData; when: string | null; copy: Copy<typeof giftOwnerEmail> }) {
  return (
    <EmailLayout preview={copy.heading}>
      <H1>{copy.heading}</H1>
      {g.bonus && <Paras muted text={copy.bonus} />}
      <Paras muted text={when ? copy.body : copy.bodyNow} />
      <Text style={{ margin: 0, fontSize: 13, color: colors.faint }}>{copy.footer}</Text>
    </EmailLayout>
  );
}
