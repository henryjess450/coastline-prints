import { Column, Link, Row, Section, Text } from "@react-email/components";
import type { OrderEmailData } from "@/lib/email/data";
import type { Copy } from "@/lib/email/copy/types";
import type { lightlabStandReceiptEmail } from "@/lib/email/copy/defs/orders-more";
import { Button, Heading, Kicker, LampLines, LightLabFrame, ll, Para, Paras, Script } from "./parts";

/** A receipt for a LightLab sale made in person: at the stand register or the self-checkout kiosk. */
export function LightLabStandReceipt({ d, signInUrl, copy }: { d: OrderEmailData; signInUrl?: string; copy: Copy<typeof lightlabStandReceiptEmail> }) {
  const care = [
    [copy.care1Title, copy.care1],
    [copy.care2Title, copy.care2],
    [copy.care3Title, copy.care3],
  ].filter(([title, text]) => title || text);
  const when = new Date(d.createdAt).toLocaleString("en-CA", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Vancouver" });
  return (
    <LightLabFrame preview={copy.preview} nextMarket={d.nextMarket}>
      <Script>{copy.script}</Script>
      <Heading>{copy.heading}</Heading>
      <Para muted>
        {copy.receiptWord} <strong style={{ color: ll.ink }}>{d.orderNumber}</strong> · {when}
        {d.source ? ` · ${d.source}` : ""}
      </Para>

      <Kicker>{copy.receiptLabel}</Kicker>
      <LampLines d={d} />

      <Kicker>{copy.careLabel}</Kicker>
      <Section style={{ backgroundColor: ll.warm, borderRadius: 14, padding: "6px 18px" }}>
        {care.map(([title, text], i) => (
          <Row key={i}>
            <Column style={{ width: 64, verticalAlign: "top", paddingTop: 10 }}>
              <Text style={{ margin: 0, fontFamily: ll.script, fontStyle: "italic", fontSize: 17, color: ll.blue }}>{title}</Text>
            </Column>
            <Column style={{ paddingTop: 10, paddingBottom: 6 }}>
              <Text style={{ margin: 0, fontSize: 14, lineHeight: "21px" }}>{text}</Text>
            </Column>
          </Row>
        ))}
      </Section>

      {signInUrl ? (
        <>
          <Kicker>{copy.accountLabel}</Kicker>
          <Paras muted text={copy.accountText} />
          <Section style={{ margin: "4px 0 18px" }}>
            <Button href={signInUrl}>{copy.buttonSignIn}</Button>
          </Section>
        </>
      ) : (
        <Section style={{ margin: "22px 0 18px" }}>
          <Button href={d.links.confirmation.replace(/\/orders\/.*/, "/lightlab")}>{copy.button}</Button>
        </Section>
      )}
      <Text style={{ margin: "0 0 18px", fontSize: 13, color: ll.muted }}>
        {copy.closing}{" "}
        <Link href={d.links.invoice} style={{ color: ll.blue }}>
          {copy.invoiceLink}
        </Link>
        {d.links.receipt && (
          <>
            {" · "}
            <Link href={d.links.receipt} style={{ color: ll.blue }}>
              {copy.squareLink}
            </Link>
          </>
        )}
      </Text>
    </LightLabFrame>
  );
}
