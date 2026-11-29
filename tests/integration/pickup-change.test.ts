/** Moving an order's pickup from the admin order page. */
import { describe, expect, it } from "vitest";
import { createPaidOrder } from "../helpers/fixtures";

const { db } = await import("@/lib/db");
const { changePickup } = await import("@/lib/orders/admin");
const { buildEmail } = await import("@/lib/email/build");
const { loadOrderEmailData } = await import("@/lib/email/data");

describe("change pickup", () => {
  it("saves any day and time and emails the customer the new one", async () => {
    const order = await createPaidOrder();
    const r = await changePickup(order.id, "2026-12-09", "18:30", { notify: true, note: "Busy week!" });
    expect(r.notified).toBe(true);
    const after = await db.order.findUnique({ where: { id: order.id } });
    expect([after!.pickupDate, after!.pickupTime]).toEqual(["2026-12-09", "18:30"]);
    expect(await db.outboxJob.count({ where: { template: "pickup-changed", dedupeKey: { startsWith: `${order.id}:` } } })).toBe(1);
    const email = await buildEmail("pickup-changed", (await loadOrderEmailData(order.id))!, { note: "Busy week!" });
    expect(email.text).toMatch(/December 9/);
    expect(email.text).toMatch(/Busy week!/);
  });

  it("can stay quiet, and refuses shipped orders", async () => {
    const order = await createPaidOrder();
    expect((await changePickup(order.id, "2026-12-10", null, { notify: false })).notified).toBe(false);
    expect(await db.outboxJob.count({ where: { template: "pickup-changed", dedupeKey: { startsWith: `${order.id}:` } } })).toBe(0);
    const shipped = await createPaidOrder({ ship: true });
    await expect(changePickup(shipped.id, "2026-12-10", "17:00")).rejects.toThrow(/ships/);
  });
});
