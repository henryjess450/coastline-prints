/** Customer emails from the connected printer: one "on the print bed", one "printed", never more. */
import { describe, expect, it } from "vitest";
import { createPaidOrder } from "../helpers/fixtures";

const { db } = await import("@/lib/db");
const { notifyPrintFinished, notifyPrintStarted, afterQuietHours, aboutTime } = await import("@/lib/bambu/notify");

async function orderWithJob(printSeconds: number) {
  const order = await createPaidOrder();
  const item = (await db.orderItem.findFirst({ where: { orderId: order.id } }))!;
  const job = await db.machineJob.create({ data: { printerId: "a1-mini", title: "t", source: "order", orderId: order.id, orderItemId: item.id, status: "PRINTING", printSeconds, startedAt: new Date() } });
  return { order, job };
}
const emails = (orderId: string, template: string) => db.outboxJob.count({ where: { template, dedupeKey: { startsWith: `${orderId}:` } } });

describe("print notifications", () => {
  it("emails once when it starts and once when it's done, and moves the order along", async () => {
    const { order, job } = await orderWithJob(3 * 3600);
    await notifyPrintStarted(order.id);
    await notifyPrintStarted(order.id); // second plate starting: no second email
    expect(await emails(order.id, "on-print-bed")).toBe(1);
    expect((await db.order.findUnique({ where: { id: order.id } }))!.status).toBe("PRINTING");

    await db.machineJob.update({ where: { id: job.id }, data: { status: "DONE" } });
    await notifyPrintFinished(order.id);
    await notifyPrintFinished(order.id);
    expect(await emails(order.id, "printed")).toBe(1);
    expect((await db.order.findUnique({ where: { id: order.id } }))!.status).toBe("POST_PROCESSING");
  });

  it("skips 'on the print bed' for a short print", async () => {
    const { order } = await orderWithJob(20 * 60);
    await notifyPrintStarted(order.id);
    expect(await emails(order.id, "on-print-bed")).toBe(0);
    expect((await db.order.findUnique({ where: { id: order.id } }))!.status).toBe("PRINTING");
  });

  it("sends it for a short print too, if it had to wait in the queue", async () => {
    const { order } = await orderWithJob(20 * 60);
    await notifyPrintStarted(order.id, true);
    expect(await emails(order.id, "on-print-bed")).toBe(1);
  });

  it("waits for every plate, and says nothing when one failed", async () => {
    const { order, job } = await orderWithJob(3600);
    const other = await db.machineJob.create({ data: { printerId: "a1-mini", title: "t2", source: "order", orderId: order.id, orderItemId: job.orderItemId, status: "WAITING" } });
    await db.machineJob.update({ where: { id: job.id }, data: { status: "DONE" } });
    await notifyPrintFinished(order.id);
    expect(await emails(order.id, "printed")).toBe(0);
    await db.machineJob.update({ where: { id: other.id }, data: { status: "FAILED" } });
    await db.machineJob.update({ where: { id: job.id }, data: { status: "FAILED" } });
    await notifyPrintFinished(order.id);
    expect(await emails(order.id, "printed")).toBe(0);
  });

  it("says nothing when you already moved the order on", async () => {
    const { order, job } = await orderWithJob(3 * 3600);
    await db.order.update({ where: { id: order.id }, data: { status: "READY_FOR_PICKUP" } });
    await notifyPrintStarted(order.id);
    await db.machineJob.update({ where: { id: job.id }, data: { status: "DONE" } });
    await notifyPrintFinished(order.id);
    expect(await db.outboxJob.count({ where: { template: { in: ["on-print-bed", "printed"] }, dedupeKey: { startsWith: `${order.id}:` } } })).toBe(0);
  });

  it("holds overnight emails until 8 am and words the time plainly", () => {
    const night = new Date("2026-11-30T07:30:00Z"); // 11:30 pm Vancouver
    expect(afterQuietHours(night).toISOString()).toBe("2026-11-30T16:00:00.000Z");
    const day = new Date("2026-11-30T20:00:00Z"); // noon
    expect(afterQuietHours(day)).toBe(day);
    expect(aboutTime(323 * 60)).toBe("about 5 h 23 min");
    expect(aboutTime(45 * 60)).toBe("about 45 min");
  });
});
