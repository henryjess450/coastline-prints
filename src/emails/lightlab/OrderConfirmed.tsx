import { Link, Section, Text } from "@react-email/components";
import type { OrderEmailData } from "@/lib/email/data";
import type { Copy } from "@/lib/email/copy/types";
import type { lightlabOrderConfirmedEmail } from "@/lib/email/copy/defs/orders-more";
import { Button, Heading, InfoBox, Kicker, LampLines, LightLabFrame, ll, Para, Paras, Script, Steps } from "./parts";

/** A LightLab order placed on the website. */
export function LightLabOrderConfirmed({ d, signInUrl, copy }: { d: OrderEmailData; signInUrl?: string; copy: Copy<typeof lightlabOrderConfirmedEmail> }) {
  // Taken at the register (or the kiosk) to make later: made by the day they picked, not taken off the shelf.
  const madeToOrder = !!signInUrl;
  const steps = [
    madeToOrder ? copy.stepMade : copy.stepShelf,
    d.shipTo ? (d.tracked ? copy.stepShipTracked : copy.stepShipLettermail) : d.atMarket ? copy.stepMarket : copy.stepPickup,
  ];
  return (
    <LightLabFrame preview={copy.preview} nextMarket={d.shipTo ? null : d.nextMarket}>
      <Script>{copy.script}</Script>
      <Heading>{madeToOrder ? copy.headingMade : d.shipTo ? copy.headingShip : copy.headingPickup}</Heading>
      <Para muted>{copy.summary}</Para>

      <Kicker>{copy.orderLabel}</Kicker>
      <LampLines d={d} />

      <Kicker>{copy.nextLabel}</Kicker>
      <Steps steps={steps} />

      {d.shipTo ? (
        <>
          <Kicker>{copy.shipLabel}</Kicker>
          <InfoBox rows={[{ label: d.shippingLabel ?? "Canada Post", value: d.shipTo.join("\n") }]} />
          <Paras muted text={copy.shipText} />
        </>
      ) : (
        <>
          <Kicker>{copy.pickupLabel}</Kicker>
          <InfoBox rows={[...(d.pickupWhen ? [{ label: madeToOrder ? copy.boxReadyBy : d.atMarket ? copy.boxMarket : copy.boxPickupTime, value: d.pickupWhen }] : []), { label: d.atMarket ? copy.boxWhere : copy.boxAddress, value: d.pickupAddress ?? "" }]} />
          <Paras muted text={madeToOrder ? copy.pickupMade : d.atMarket ? copy.pickupMarket : copy.pickupText} />
        </>
      )}

      <Section style={{ margin: "14px 0 18px" }}>
        <Button href={signInUrl ?? d.links.status}>{signInUrl ? copy.buttonSignIn : copy.button}</Button>
      </Section>
      <Text style={{ margin: "0 0 18px", fontSize: 13, color: ll.muted }}>
        {copy.closing}{" "}
        <Link href={d.links.confirmation} style={{ color: ll.blue }}>
          {copy.closingLink}
        </Link>
        {d.links.receipt && (
          <>
            {" "}{copy.closingSquare}{" "}
            <Link href={d.links.receipt} style={{ color: ll.blue }}>
              {copy.squareLink}
            </Link>
          </>
        )}
        .
      </Text>
    </LightLabFrame>
  );
}
