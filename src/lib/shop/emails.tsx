import "server-only";
import { Img, Section, Text } from "@react-email/components";
import { render, toPlainText } from "@react-email/render";
import { lightlab } from "@config/lightlab";
import { shopConfig } from "@config/shops";
import { privateSite } from "@config/private.server";
import { accentFor, EmailLayout, H1, P, Paras, PillButton } from "@/emails/components/Layout";
import { emailCopy } from "@/lib/email/copy/server";
import { backInStockEmail, stockAlertEmail } from "@/lib/email/copy/defs/lightlab";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/email/data";
import type { OutgoingEmail } from "@/lib/email/transport";
import { money } from "@/lib/format";
import { toProductDto } from "./products.server";
import { inStock, notDropped, unitPrice, variantOf } from "./types";

const accent = accentFor(true);

/** What the stock alert shows, loaded from the product (or made up for the Admin > Emails preview). */
export type StockAlertData = { label: string; left: number; waiting: number; lightlab: boolean; adminUrl: string };

/** To the owner: a product (or option) is running low or just sold out. Null if it's gone. */
export async function buildStockAlertEmail(payload: { productId?: string; variantId?: string; left?: number }): Promise<OutgoingEmail | null> {
  const row = await db.shopProduct.findUnique({ where: { id: payload.productId ?? "" } });
  if (!row) return null;
  const p = toProductDto(row);
  const option = variantOf(p, payload.variantId || null);
  const left = payload.left ?? 0;
  const waiting = left === 0 ? await db.restockRequest.count({ where: { productId: p.id, notifiedAt: null } }) : 0;
  const shop = shopConfig(p.shop);
  return renderStockAlertEmail({
    label: option ? `${p.name} (${option.name})` : p.name,
    left,
    waiting,
    lightlab: shop.id === "lightlab",
    adminUrl: `${appUrl()}${shop.admin}/products/${p.id}`,
  });
}

export async function renderStockAlertEmail(d: StockAlertData): Promise<OutgoingEmail> {
  const copy = await emailCopy(stockAlertEmail, { product: d.label, left: d.left, waiting: d.waiting, shop: d.lightlab ? "LightLab" : "Shop" });
  const subject = d.left === 0 ? copy.subject : copy.subjectLow;
  const html = await render(
    <EmailLayout brand={d.lightlab ? "lightlab" : "coastline"} preview={subject} footerNote={copy.footer}>
      <H1>{subject}</H1>
      <Paras muted text={d.left === 0 ? copy.soldOut : copy.low} />
      {d.waiting > 0 && <P>{d.waiting === 1 ? copy.waitingOne : copy.waitingMany}</P>}
      <Section style={{ margin: "18px 0 4px" }}>
        <PillButton accent={d.lightlab ? accent : undefined} href={d.adminUrl}>
          {copy.button}
        </PillButton>
      </Section>
    </EmailLayout>,
  );
  return { to: privateSite.ownerEmail, subject, html, text: toPlainText(html) };
}

/** What the back-in-stock email shows. */
export type RestockData = { email: string; label: string; name: string; price: string; image: string | null; url: string; dropped: boolean; editionSize: number | null };

/** To a shopper who asked: the product they wanted is back. Null if it isn't any more (skipped, not failed). */
export async function buildRestockEmail(payload: { requestId?: string }): Promise<OutgoingEmail | null> {
  const req = await db.restockRequest.findUnique({ where: { id: payload.requestId ?? "" }, include: { product: true } });
  if (!req || !req.product.active) return null;
  const p = toProductDto(req.product);
  const variantId = req.variantId || null;
  if (variantId && !variantOf(p, variantId)) return null;
  if (inStock(p, variantId) === 0 || notDropped(p)) return null;
  const option = variantOf(p, variantId);
  return renderRestockEmail({
    email: req.email,
    label: option ? `${p.name} (${option.name})` : p.name,
    name: p.name,
    price: money(unitPrice(p, variantId)),
    image: p.images[0] ? `${appUrl()}${p.images[0]}` : null,
    url: `${appUrl()}/lightlab/${p.slug}`,
    // A drop: it's new, not back. Limited runs say how many there are.
    dropped: !!p.dropAt,
    editionSize: p.editionSize ?? null,
  });
}

export async function renderRestockEmail(d: RestockData): Promise<OutgoingEmail> {
  const copy = await emailCopy(backInStockEmail, { product: d.label, price: d.price, editionSize: d.editionSize, lightlab: lightlab.name });
  const subject = d.dropped ? copy.subjectDrop : copy.subject;
  const body = d.dropped ? `${copy.bodyDrop}${d.editionSize != null ? ` ${copy.limitedRun}` : ""}` : copy.body;
  const html = await render(
    <EmailLayout brand="lightlab" preview={d.dropped ? copy.previewDrop : copy.preview} footerNote={d.dropped ? copy.footerDrop : copy.footer}>
      <H1>{d.dropped ? copy.headingDrop : copy.heading}</H1>
      <Paras muted text={body} />
      {d.image && <Img src={d.image} alt={d.name} width={260} style={{ display: "block", width: 260, height: "auto", borderRadius: 16, margin: "10px 0 14px" }} />}
      <Text style={{ margin: "0 0 18px", fontSize: 18, fontWeight: 700, color: accent.brand }}>{d.price}</Text>
      <PillButton accent={accent} href={d.url}>
        {copy.button}
      </PillButton>
    </EmailLayout>,
  );
  return { to: d.email, replyTo: privateSite.ownerEmail, subject, html, text: toPlainText(html) };
}

/**
 * After the owner changes stock: email everyone waiting on something that's
 * now in stock (once each). Returns how many were queued.
 */
export async function queueRestockEmails(productId: string) {
  const row = await db.shopProduct.findUnique({ where: { id: productId }, include: { restockRequests: { where: { notifiedAt: null } } } });
  if (!row || !row.active || !row.restockRequests.length) return 0;
  const p = toProductDto(row);
  if (notDropped(p)) return 0;
  const ready = row.restockRequests.filter((r) => {
    const v = r.variantId || null;
    return (!v || variantOf(p, v)) && inStock(p, v) !== 0;
  });
  if (!ready.length) return 0;
  await db.$transaction([
    ...ready.map((r) => db.outboxJob.create({ data: { kind: "email", template: "lightlab-back-in-stock", payload: JSON.stringify({ orderId: "", requestId: r.id }), dedupeKey: `restock:${r.id}` } })),
    db.restockRequest.updateMany({ where: { id: { in: ready.map((r) => r.id) } }, data: { notifiedAt: new Date() } }),
  ]);
  return ready.length;
}

/** Drops that have gone live with people waiting: email them now (run every minute). */
export async function releaseDrops(now = new Date()) {
  const due = await db.shopProduct.findMany({ where: { active: true, dropAt: { lte: now }, restockRequests: { some: { notifiedAt: null } } }, select: { id: true } });
  let n = 0;
  for (const p of due) n += await queueRestockEmails(p.id);
  return n;
}
