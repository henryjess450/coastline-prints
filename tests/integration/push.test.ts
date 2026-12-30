/** Admin app notifications: who gets them, retries, and devices that went away. The push services are faked. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ sent: [] as { to: string; body: { title: string; body: string } }[], fail: {} as Record<string, number> }));
vi.mock("web-push", async (orig) => {
  const real = await orig<typeof import("web-push")>();
  const sendNotification = async (sub: { endpoint: string }, body: string) => {
    const code = fake.fail[sub.endpoint];
    if (code) throw new real.WebPushError("no", code, {}, "no", sub.endpoint);
    fake.sent.push({ to: sub.endpoint, body: JSON.parse(body) });
  };
  return { ...real, sendNotification };
});
const { db } = await import("@/lib/db");
const { deliverPush, pushOwner, pushPublicKey } = await import("@/lib/notify/push");
const { processOutbox } = await import("@/lib/notify/outbox");

const A = "https://push.test/phone-a", B = "https://push.test/phone-b";
const msg = { title: "Luca is printing", body: "Dragon", url: "/admin/print-now" };
beforeEach(async () => {
  Object.assign(fake, { sent: [], fail: {} });
  await db.outboxJob.deleteMany({});
  await db.pushDevice.deleteMany({});
  for (const endpoint of [A, B]) await db.pushDevice.create({ data: { endpoint, p256dh: "k", auth: "a", label: "iPhone" } });
});

describe("admin notifications", () => {
  it("go to every device, once per event", async () => {
    await pushOwner(msg, "push:test:1");
    await pushOwner(msg, "push:test:1");
    await vi.waitFor(() => expect(fake.sent.map((s) => s.to).sort()).toEqual([A, B]));
    await processOutbox();
    expect(fake.sent).toHaveLength(2);
    expect(fake.sent[0].body.title).toBe("Luca is printing");
  });

  it("forget a device that turned them off, and still reach the rest", async () => {
    fake.fail[A] = 410;
    expect(await deliverPush(msg)).toBe(1);
    expect((await db.pushDevice.findMany()).map((d) => d.endpoint)).toEqual([B]);
  });

  it("try again only when nobody could be reached, and not hours later", async () => {
    fake.fail = { [A]: 500, [B]: 500 };
    await expect(deliverPush(msg)).rejects.toThrow(/500/);
    fake.fail = {};
    await db.outboxJob.create({ data: { kind: "push", template: "push", payload: JSON.stringify({ message: msg }), createdAt: new Date(Date.now() - 3 * 3600_000) } });
    await processOutbox();
    expect(fake.sent).toEqual([]);
  });

  it("keep the same key, and queue nothing with no devices", async () => {
    expect(await pushPublicKey()).toBe(await pushPublicKey());
    await db.pushDevice.deleteMany({});
    await pushOwner(msg);
    expect(await db.outboxJob.count({ where: { kind: "push" } })).toBe(0);
  });
});
