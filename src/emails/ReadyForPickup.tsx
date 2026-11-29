import { Section, Text } from "@react-email/components";
import type { OrderEmailData } from "@/lib/email/data";
import type { Copy } from "@/lib/email/copy/types";
import type { readyForPickupEmail } from "@/lib/email/copy/defs/orders";
import { AddressBox, colors, EmailLayout, H1, Label, Paras, PillButton, accentFor } from "./components/Layout";

export function ReadyForPickup({ d, copy }: { d: OrderEmailData; copy: Copy<typeof readyForPickupEmail> }) {
  const accent = accentFor(d.lightlab);
  return (
    <EmailLayout preview={copy.subject} brand={d.lightlab ? "lightlab" : "coastline"}>
      <H1>{copy.heading}</H1>
      <Paras muted text={d.lightlab ? copy.introLightLab : copy.intro} />
      <Label accent={accent}>Pickup details</Label>
      <AddressBox accent={accent} address={d.pickupAddress ?? ""} when={d.pickupWhen} />
      <Paras muted text={d.atMarket ? copy.market : d.pickupWhen ? copy.booked : copy.notBooked} />

      <Label accent={accent}>Your items</Label>
      {d.items.map((it, i) => (
        <Text key={i} style={{ margin: "0 0 4px", fontSize: 14 }}>
          {it.fileName} × {it.quantity} · {it.material} {it.colorName}
        </Text>
      ))}

      <Text style={{ margin: "18px 0", fontSize: 13, lineHeight: "20px", color: colors.faint }}>{copy.collectBy}</Text>
      <Section>
        <PillButton accent={accent} href={d.links.status}>{copy.button}</PillButton>
      </Section>
    </EmailLayout>
  );
}
