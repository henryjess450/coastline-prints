import { Section, Text } from "@react-email/components";
import type { OrderEmailData } from "@/lib/email/data";
import type { Copy } from "@/lib/email/copy/types";
import type { ownerNewOrderEmail } from "@/lib/email/copy/defs/orders-more";
import { colors, EmailLayout, H1, Label, P, PillButton, ShipToBox } from "./components/Layout";
import { ItemTable } from "./ItemTable";

export function OwnerNewOrder({ d, copy }: { d: OrderEmailData; copy: Copy<typeof ownerNewOrderEmail> }) {
  const line = { margin: "0 0 2px", fontSize: 15, lineHeight: "22px" };
  return (
    <EmailLayout preview={copy.preview} footerNote={copy.footer}>
      <H1>{copy.heading}</H1>
      <P muted>{copy.summary}</P>

      <Label>{copy.customerLabel}</Label>
      <Text style={line}>{d.customerName}</Text>
      {d.returning && <Text style={{ ...line, fontWeight: 700, color: colors.brand }}>★ {d.returning}</Text>}
      <Text style={line}>
        <a href={`mailto:${d.customerEmail}`} style={{ color: colors.brand }}>
          {d.customerEmail}
        </a>
      </Text>
      <Text style={line}>
        <a href={`tel:${d.customerPhone.replace(/[^\d+]/g, "")}`} style={{ color: colors.brand }}>
          {d.customerPhone}
        </a>
      </Text>

      {d.shipTo ? (
        <>
          <Label>{copy.shipLabel}</Label>
          <ShipToBox lines={d.shipTo} label={d.shippingLabel ?? "Ship to"} />
        </>
      ) : (
        <>
          <Label>{copy.pickupLabel}</Label>
          <Text style={{ ...line, fontWeight: 700, color: colors.brand }}>{d.pickupWhen ?? copy.notBooked}</Text>
        </>
      )}

      {d.notes && (
        <>
          <Label>{copy.notesLabel}</Label>
          <Section style={{ backgroundColor: colors.brandSoft, borderRadius: 10, padding: "10px 14px" }}>
            <Text style={{ margin: 0, fontSize: 14, lineHeight: "21px", whiteSpace: "pre-wrap" }}>{d.notes}</Text>
          </Section>
        </>
      )}

      <Label>{copy.itemsLabel}</Label>
      <ItemTable d={d} detail />

      <Section style={{ margin: "22px 0 4px" }}>
        <PillButton href={d.links.admin}>{copy.button}</PillButton>
      </Section>
    </EmailLayout>
  );
}
