import { Link, Section, Text } from "@react-email/components";
import type { OrderEmailData } from "@/lib/email/data";
import type { Copy } from "@/lib/email/copy/types";
import type { shippedEmail } from "@/lib/email/copy/defs/orders";
import { accentFor, EmailLayout, H1, Label, P, Paras, PillButton, ShipToBox } from "./components/Layout";

export function Shipped({ d, note, copy }: { d: OrderEmailData; note?: string | null; copy: Copy<typeof shippedEmail> }) {
  const accent = accentFor(d.lightlab);
  return (
    <EmailLayout preview={copy.subject} brand={d.lightlab ? "lightlab" : "coastline"}>
      <H1>{copy.heading}</H1>
      <Paras muted text={copy.intro} />
      {note && <P>{note}</P>}

      {d.tracking && (
        <>
          <Label accent={accent}>Tracking number</Label>
          <Text style={{ margin: "0 0 6px", fontSize: 18, fontWeight: 700, fontFamily: "monospace", color: accent.brand }}>
            <Link href={d.tracking.url} style={accent.link}>
              {d.tracking.number}
            </Link>
          </Text>
        </>
      )}

      {!d.tracked && <Paras muted text={copy.untracked} />}

      {d.shipTo && (
        <>
          <Label accent={accent}>Shipping to</Label>
          <ShipToBox accent={accent} lines={d.shipTo} label={d.shippingLabel ?? "Canada Post"} />
        </>
      )}

      <Label accent={accent}>Your items</Label>
      {d.items.map((it, i) => (
        <Text key={i} style={{ margin: "0 0 4px", fontSize: 14 }}>
          {it.fileName} × {it.quantity} · {it.material} {it.colorName}
        </Text>
      ))}

      <Section style={{ marginTop: 18 }}>
        <PillButton accent={accent} href={d.tracking?.url ?? d.links.status}>{d.tracking ? copy.buttonTracked : copy.buttonUntracked}</PillButton>
      </Section>
      <Paras muted text={copy.closing} />
    </EmailLayout>
  );
}
