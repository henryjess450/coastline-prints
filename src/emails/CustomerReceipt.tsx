import { Link, Section, Text } from "@react-email/components";
import type { OrderEmailData } from "@/lib/email/data";
import type { Copy } from "@/lib/email/copy/types";
import type { customerReceiptEmail } from "@/lib/email/copy/defs/orders-more";
import { accentFor, AddressBox, colors, EmailLayout, H1, Label, P, Paras, PillButton, ShipToBox } from "./components/Layout";
import { ItemTable } from "./ItemTable";

/**
 * Coastline order confirmation (LightLab orders have their own designs).
 * `signInUrl`: an order taken at the register, where we also made their account. One tap signs them in.
 */
export function CustomerReceipt({ d, signInUrl, copy }: { d: OrderEmailData; signInUrl?: string; copy: Copy<typeof customerReceiptEmail> }) {
  const accent = accentFor(d.lightlab);
  const steps = [
    ...(d.products ? [copy.stepShop1, copy.stepShop2] : [copy.stepPrintFiles1, copy.stepPrintFiles2]),
    d.shipTo ? (d.tracked ? copy.stepShipTracked : copy.stepShipLettermail) : copy.stepPickup,
  ];
  return (
    <EmailLayout preview={copy.preview} brand={d.lightlab ? "lightlab" : "coastline"}>
      <H1>{copy.heading}</H1>
      <P muted>{copy.summary}</P>

      <Label accent={accent}>{copy.orderLabel}</Label>
      <ItemTable d={d} />
      <Text style={{ margin: "10px 0 0", fontSize: 13 }}>
        {copy.invoiceNote}{" "}
        <Link href={d.links.invoice} style={accent.link}>
          {copy.invoiceLink}
        </Link>
        {d.links.receipt && (
          <>
            {" · "}
            <Link href={d.links.receipt} style={accent.link}>
              {copy.squareLink}
            </Link>
          </>
        )}
      </Text>

      <Label accent={accent}>{copy.nextLabel}</Label>
      {steps.map((s, i) => (
        <Text key={i} style={{ margin: "0 0 6px", fontSize: 15, lineHeight: "22px" }}>
          <span style={{ display: "inline-block", width: 22, height: 22, lineHeight: "22px", borderRadius: 999, backgroundColor: accent.brand, color: "#fff", textAlign: "center", fontSize: 12, fontWeight: 700, marginRight: 8 }}>{i + 1}</span>
          {s}
        </Text>
      ))}

      {d.shipTo ? (
        <>
          <Label accent={accent}>{copy.shipLabel}</Label>
          <Paras muted text={copy.shipText} />
          <ShipToBox accent={accent} lines={d.shipTo} />
        </>
      ) : (
        <>
          <Label accent={accent}>{copy.pickupLabel}</Label>
          <Paras muted text={d.atMarket ? copy.pickupMarket : signInUrl ? copy.pickupRegister : d.pickupWhen ? copy.pickupBooked : copy.pickupUnbooked} />
          <AddressBox accent={accent} address={d.pickupAddress ?? ""} when={d.pickupWhen} whenLabel={signInUrl ? copy.readyByLabel : undefined} />
          {!d.atMarket && <Text style={{ margin: "0 0 20px", fontSize: 12, color: colors.faint }}>{copy.keepPrivate}</Text>}
        </>
      )}

      {signInUrl ? (
        <>
          <Label accent={accent}>{copy.accountLabel}</Label>
          <Paras muted text={copy.accountText} />
          <Section style={{ margin: "8px 0 4px" }}>
            <PillButton accent={accent} href={signInUrl}>{copy.buttonSignIn}</PillButton>
          </Section>
        </>
      ) : (
        <Section style={{ margin: "8px 0 4px" }}>
          <PillButton accent={accent} href={d.links.status}>{copy.button}</PillButton>
        </Section>
      )}
      <P muted>
        {copy.closing}{" "}
        <Link href={d.links.confirmation} style={accent.link}>
          {copy.closingLink}
        </Link>
        .
      </P>
    </EmailLayout>
  );
}
