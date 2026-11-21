import { notFound } from "next/navigation";
import { CustomerScreen } from "@/components/pos/CustomerScreen";
import { Growing } from "./Growing";
import type { PosScreen } from "@/lib/pos/types";
import { listProducts } from "@/lib/shop/products.server";

export const metadata = { title: "Register display preview", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * DEV ONLY: the customer display at the register with made-up sales, using
 * this database's products. ?view=cart|hello|plain|paying|done|lookup|redeem|grow, ?brand=coastline.
 * 404 in production.
 */
export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string; brand?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const { view = "cart", brand: b } = await searchParams;
  const brand = b === "coastline" ? "coastline" : "lightlab";
  const products = await listProducts({ shop: brand });
  const [a, c] = products;
  const lines: PosScreen["lines"] = [
    ...(a ? [{ key: "product-0", kind: "product" as const, name: a.name, detail: a.variants[0]?.name, quantity: 1, cents: a.priceCents, image: a.images[0] }] : []),
    ...(c ? [{ key: "product-1", kind: "product" as const, name: c.name, quantity: 2, cents: c.priceCents * 2, image: c.images[0] }] : []),
    { key: "custom-0", kind: "custom", name: "Gift wrap", quantity: 1, cents: 300 },
  ];
  const totalCents = lines.reduce((s, l) => s + (l.cents ?? 0), 0) - 500;
  const greeting = { name: "Sam", points: 240 };
  const cart: PosScreen = { stage: "cart", brand, lines, discounts: [{ label: "Rewards: $5 off", cents: 500 }], totalCents, email: "sam@example.test", greeting };
  const screens: Record<string, PosScreen> = {
    cart,
    plain: { ...cart, greeting: undefined, email: undefined, discounts: [], totalCents: totalCents + 500 },
    paying: { ...cart, payment: "CASH", tenderedCents: 10000 },
    hello: { stage: "idle", brand, greeting },
    redeem: { ...cart, popup: { id: "preview", kind: "redeem", name: "Sam", points: 640, totalCents, prizes: [{ id: "five-off", title: "$5 off", points: 200, valueCents: 500 }, { id: "fifteen-off", title: "$15 off", points: 500, valueCents: 1500 }] } },
    lookup: { ...cart, greeting: undefined, email: undefined, popup: { id: "preview", kind: "lookup" } },
    done: { stage: "done", brand, totalCents, email: "sam@example.test", orderNumber: "LL-1042", emailed: true, greeting },
  };
  if (view === "grow") return <Growing base={{ ...cart, discounts: [] }} pool={lines} />;
  return <CustomerScreen screen={screens[view] ?? cart} />;
}
