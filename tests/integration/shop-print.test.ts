/** LightLab orders printing themselves from the product's .gcode.3mf. The printer and camera are faked. */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({ slots: [] as unknown[], started: [] as { title: string; amsMapping: number[] }[] }));
vi.mock("@/lib/bambu/printer", () => ({
  bambuSettings: () => ({ host: "x", serial: "x", code: "x" }),
  printerLive: async () => ({ configured: true, online: true, state: "IDLE", percent: 0, remainingMin: 0, job: "", slots: fake.slots, loaded: null, error: null, updatedAt: Date.now() }),
  isIdle: () => true,
  uploadToPrinter: async () => {},
  removeFromPrinter: async () => 0,
  startOnPrinter: async (_id: string, opts: { title: string; amsMapping: number[] }) => void fake.started.push(opts),
}));
vi.mock("@/lib/bambu/camera", () => ({ checkPlate: async () => ({ clear: true, changed: 0 }) }));
vi.mock("@/lib/bambu/window", () => ({ checkWindow: () => ({ ok: true }) }));

const { db } = await import("@/lib/db");
const { getStorage } = await import("@/lib/storage");
const { prepareShopJobs } = await import("@/lib/bambu/jobs");
const { matchSpools, pickPrintFile } = await import("@/lib/bambu/shop-print");

const ORCA = new Uint8Array(readFileSync("tests/fixtures/orca-cube.gcode.3mf")); // one PLA filament
const slot = (index: number, color: string, type = "PLA") => ({ index, label: `A${index + 1}`, type, color, name: type, remain: 80, empty: false });

async function lightlabOrder(opts: { stock?: number | null; files?: string[]; variant?: string; quantity?: number } = {}) {
  const product = await db.shopProduct.create({
    data: {
      slug: `lamp-${randomUUID().slice(0, 8)}`,
      name: "Wave Lamp",
      priceCents: 4500,
      stock: opts.stock ?? null,
      variants: JSON.stringify([{ id: "yellow1", name: "Yellow", priceCents: null, stock: null, hex: "#f5d000" }]),
    },
  });
  for (const name of opts.files ?? ["wave-lamp.gcode.3mf"]) {
    const key = `shop-files/${randomUUID()}-${name}`;
    await getStorage().put(key, ORCA);
    await db.shopProductFile.create({ data: { productId: product.id, fileName: name, storageKey: key, sizeBytes: ORCA.length } });
  }
  const checkout = await db.checkout.create({ data: { idempotencyKey: randomUUID(), cart: "{}", totalCents: 4500, customerName: "Jordan Lee", customerEmail: "j@example.com", customerPhone: "6045550123" } });
  const id = randomUUID().slice(0, 4).toUpperCase();
  const order = await db.order.create({
    data: {
      orderNumber: `LL-2611-${id}`, viewToken: randomUUID(), checkoutId: checkout.id, customerName: "Jordan Lee", customerEmail: "j@example.com", customerPhone: "6045550123",
      subtotalCents: 4500, baseFeeCents: 0, totalCents: 4500, squarePaymentId: `pay_${randomUUID()}`,
      items: { create: { productId: product.id, variantId: opts.variant ?? "yellow1", fileName: "Wave Lamp", scaleX: 1, scaleY: 1, scaleZ: 1, orientation: 0, sizeX: 0, sizeY: 0, sizeZ: 0, material: "PLA", colorId: "yellow1", colorName: "Yellow", quality: "standard", infill: "standard", quantity: opts.quantity ?? 1, printerId: "lightlab", printerName: "LightLab", gramsEach: 0, hoursEach: 0, unitCents: 4500, lineCents: 4500 } },
    },
  });
  return order;
}
const jobsOf = (orderId: string) => db.machineJob.findMany({ where: { orderId }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  fake.started = [];
  fake.slots = [slot(0, "#000000"), slot(1, "#F2D200"), slot(2, "#FFFFFF", "PETG")];
  await db.machineJob.updateMany({ where: { status: { in: ["PRINTING", "STARTING", "WAITING", "ASK"] } }, data: { status: "DONE" } });
  await db.setting.upsert({ where: { key: "on-demand-since" }, create: { key: "on-demand-since", value: JSON.stringify("2000-01-01T00:00:00Z") }, update: { value: JSON.stringify("2000-01-01T00:00:00Z") } });
});

describe("LightLab auto-print", () => {
  it("starts by itself on the spool matching the customer's colour, with the order on the screen", async () => {
    const order = await lightlabOrder();
    await prepareShopJobs();
    const [job] = await jobsOf(order.id);
    expect(job.status).toBe("PRINTING");
    expect(fake.started).toEqual([expect.objectContaining({ amsMapping: [1], title: `${order.orderNumber} · Jordan L.` })]);
    await prepareShopJobs(); // runs every minute: no second job
    expect(await jobsOf(order.id)).toHaveLength(1);
  });

  it("asks you when the colour isn't loaded", async () => {
    fake.slots = [slot(0, "#000000")];
    const order = await lightlabOrder();
    await prepareShopJobs();
    const [job] = await jobsOf(order.id);
    expect(job.status).toBe("ASK");
    expect(job.error).toMatch(/isn't loaded/);
    expect(fake.started).toEqual([]);
    expect(await db.outboxJob.findUnique({ where: { dedupeKey: `print-approval:${job.id}` } })).not.toBeNull();
  });

  it("leaves shelf stock and products with no print file alone", async () => {
    const shelf = await lightlabOrder({ stock: 4 });
    const noFile = await lightlabOrder({ files: ["wave-lamp.stl"] });
    await prepareShopJobs();
    expect(await jobsOf(shelf.id)).toHaveLength(0);
    expect(await jobsOf(noFile.id)).toHaveLength(0);
  });

  it("makes one print per lamp; the next waits for the printer", async () => {
    const order = await lightlabOrder({ quantity: 2 });
    await prepareShopJobs();
    const jobs = await jobsOf(order.id);
    expect(jobs.map((j) => j.status).sort()).toEqual(["PRINTING", "WAITING"]);
  });

  it("picks the file named for the option when there are several", () => {
    const files = [{ fileName: "wave-white.gcode.3mf", storageKey: "a" }, { fileName: "wave-yellow.gcode.3mf", storageKey: "b" }, { fileName: "notes.stl", storageKey: "c" }];
    expect(pickPrintFile(files, "Yellow")?.storageKey).toBe("b");
    expect(pickPrintFile(files, "Blue")).toBeNull();
    expect(pickPrintFile(files.slice(0, 1), null)?.storageKey).toBe("a");
  });

  it("matches multicolour files by their own colours", () => {
    const slots = [slot(0, "#000000"), slot(1, "#FFFFFF")];
    expect(matchSpools([{ id: 1, type: "PLA", color: "#FFFFFF" }, { id: 2, type: "PLA", color: "#111111" }], slots, "#f5d000")).toEqual({ mapping: [1, 0] });
    expect("missing" in matchSpools([{ id: 1, type: "PETG", color: "#FFFFFF" }], slots, null)).toBe(true);
  });
});

describe("Start 3D print on an order", () => {
  it("sends an older order as if it was just bought, once", async () => {
    await db.setting.update({ where: { key: "on-demand-since" }, data: { value: JSON.stringify(new Date(Date.now() + 60_000).toISOString()) } });
    const order = await lightlabOrder();
    await prepareShopJobs();
    expect(await jobsOf(order.id)).toHaveLength(0); // older than on-demand: not picked up by itself
    const { startOrderPrint } = await import("@/lib/bambu/jobs");
    const r = await startOrderPrint(order.id);
    expect(r).toEqual({ ok: true, message: expect.stringContaining("1 printing") });
    expect((await startOrderPrint(order.id)).ok).toBe(false); // already with the printer
  });
});
