/** On-demand printing: approve → window → clear plate → start. The printer and camera are faked. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

const fake = vi.hoisted(() => ({ idle: true, plateClear: true, job: "", started: [] as unknown[] }));
vi.mock("@/lib/bambu/printer", () => ({
  bambuSettings: () => ({ host: "x", serial: "x", code: "x" }),
  printerLive: async () => ({ configured: true, online: true, state: fake.idle ? "IDLE" : "RUNNING", percent: 0, remainingMin: 0, job: fake.job, slots: [], loaded: null, error: null, updatedAt: Date.now() }),
  isIdle: (l: { state: string }) => l.state === "IDLE",
  uploadToPrinter: async () => {},
  removeFromPrinter: async () => 0,
  startOnPrinter: async (_id: string, opts: unknown) => void fake.started.push(opts),
}));
vi.mock("@/lib/bambu/camera", () => ({ snapshot: async () => Buffer.from([0xff, 0xd8, 9]), checkPlate: async () => (fake.plateClear ? { clear: true, changed: 0 } : { clear: false, changed: 0.2, reason: "Something is on it." }) }));

const { db } = await import("@/lib/db");
const { approveJob, createUploadJob, machineTick, sayPlateClear, scheduleWaiting, startWaitingNow } = await import("@/lib/bambu/jobs");
const { forecast, moveInLine, waitingInLine } = await import("@/lib/bambu/queue");
const { checkWindow } = await import("@/lib/bambu/window");
const { setPrinterService } = await import("@/lib/printers/service");

const sliced = (seconds: number) =>
  zipSync({
    "Metadata/slice_info.config": strToU8(`<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="${seconds}"/><filament id="1" type="PLA" color="#FFFFFF" used_g="5"/></plate></config>`),
    "Metadata/plate_1.gcode": strToU8("G28"),
  });

beforeEach(async () => {
  fake.idle = true;
  fake.plateClear = true;
  fake.started = [];
  fake.job = "";
  await db.setting.deleteMany({ where: { key: { startsWith: "plate-clear" } } });
  await db.machineJob.updateMany({ where: { status: { in: ["PRINTING", "STARTING", "WAITING"] } }, data: { status: "DONE" } });
  await setPrinterService("a1-mini", null);
});

describe("press go", () => {
  it("starts your file with the chosen AMS slot when the plate is clear", async () => {
    const job = await createUploadJob("a1-mini", "benchy.gcode.3mf", sliced(600));
    const r = await approveJob(job.id, [2], { anyTime: true });
    expect(r.ok).toBe(true);
    expect(fake.started).toEqual([expect.objectContaining({ plate: 1, amsMapping: [2], title: "benchy" })]);
    expect((await db.machineJob.findUnique({ where: { id: job.id } }))!.status).toBe("PRINTING");
  });

  it("won't start on top of something: waits and emails you", async () => {
    fake.plateClear = false;
    const job = await createUploadJob("a1-mini", "cube.gcode.3mf", sliced(600));
    const r = await approveJob(job.id, [0], { anyTime: true });
    expect(r.ok).toBe(true);
    expect(fake.started).toEqual([]);
    const after = await db.machineJob.findUnique({ where: { id: job.id } });
    expect(after!.status).toBe("WAITING");
    expect(after!.error).toMatch(/clear build plate/);
    expect(await db.outboxJob.findUnique({ where: { dedupeKey: `plate-blocked:${job.id}` } })).not.toBeNull();
  });

  it("starts anyway when you tick that the plate is clear", async () => {
    fake.plateClear = false;
    const job = await createUploadJob("a1-mini", "cube2.gcode.3mf", sliced(600));
    await approveJob(job.id, [0], { anyTime: true, plateConfirmed: true });
    expect(fake.started).toHaveLength(1);
  });

  it("refuses while the printer is out of service", async () => {
    await setPrinterService("a1-mini", { reason: "clog", backOn: null });
    const job = await createUploadJob("a1-mini", "x.gcode.3mf", sliced(600));
    const r = await approveJob(job.id, [0], { anyTime: true });
    expect(r.ok).toBe(false);
    expect(fake.started).toEqual([]);
  });

  it("an on-demand job never runs past the cutoff: one too long for a day is refused", async () => {
    const job = await createUploadJob("a1-mini", "huge.gcode.3mf", sliced(20 * 3600));
    await db.machineJob.update({ where: { id: job.id }, data: { source: "order", status: "ASK" } });
    const r = await approveJob(job.id, [0]);
    expect(r.ok).toBe(false);
    expect(fake.started).toEqual([]);
  });
});

describe("print it anyway, past the cutoff", () => {
  const LATE = new Date("2026-12-30T04:40:00Z"); // 8:40 pm
  const order = async (seconds = 3600, source = "order") => {
    const job = await createUploadJob("a1-mini", "late.gcode.3mf", sliced(seconds));
    return db.machineJob.update({ where: { id: job.id }, data: { source, status: "ASK" } });
  };
  const get = (id: string) => db.machineJob.findUniqueOrThrow({ where: { id } });
  beforeEach(() => void vi.useFakeTimers({ toFake: ["Date"], now: LATE }));
  afterEach(() => void vi.useRealTimers());

  it("waits for morning without it, and starts now with it (orders, print pages, and ones longer than a day)", async () => {
    const waits = await order();
    expect((await approveJob(waits.id, [0])).ok).toBe(true);
    expect(fake.started).toHaveLength(0);
    expect((await startWaitingNow(waits.id, {})).ok).toBe(false);
    expect(await startWaitingNow(waits.id, { anyTime: true })).toEqual({ ok: true, message: "Started." });
    for (const [seconds, source] of [[3600, "page"], [20 * 3600, "order"]] as const) {
      await db.machineJob.updateMany({ where: { status: "PRINTING" }, data: { status: "DONE" } });
      expect((await approveJob((await order(seconds, source)).id, [0], { anyTime: true })).ok).toBe(true);
    }
    expect(fake.started).toHaveLength(3);
  });

  it("can be set for a late time, and starts by itself then", async () => {
    const job = await order();
    await approveJob(job.id, [0]);
    const at = new Date("2026-12-30T04:47:00Z"); // 8:47 pm
    expect((await scheduleWaiting(job.id, at)).ok).toBe(false);
    expect((await scheduleWaiting(job.id, at, true)).ok).toBe(true);
    await machineTick();
    expect(fake.started).toHaveLength(0);
    vi.setSystemTime(new Date("2026-12-30T04:47:30Z"));
    await machineTick();
    expect(fake.started).toHaveLength(1);
  });

  it("is remembered while the printer is busy or the plate isn't clear", async () => {
    const job = await order();
    fake.plateClear = false;
    await approveJob(job.id, [0], { anyTime: true });
    fake.idle = false;
    await machineTick();
    expect(await get(job.id)).toMatchObject({ status: "WAITING", startAfter: null, anyTime: true });
    fake.idle = fake.plateClear = true;
    await machineTick();
    expect(fake.started).toHaveLength(1);
  });
});

describe("a queued print starting", () => {
  it("notifies you, but not when you just pressed Go", async () => {
    const device = await db.pushDevice.create({ data: { endpoint: "https://push.test/queue", p256dh: "k", auth: "a", label: "iPhone" } });
    const told = (id: string) => db.outboxJob.count({ where: { dedupeKey: `push:started:${id}` } });
    const now = await createUploadJob("a1-mini", "now.gcode.3mf", sliced(600));
    await approveJob(now.id, [0], { anyTime: true });
    expect(await told(now.id)).toBe(0);

    fake.idle = false;
    const next = await createUploadJob("a1-mini", "next.gcode.3mf", sliced(600));
    await approveJob(next.id, [0], { anyTime: true });
    await db.machineJob.update({ where: { id: now.id }, data: { status: "DONE" } });
    await db.machineJob.update({ where: { id: next.id }, data: { approvedAt: new Date(Date.now() - 3600_000) } });
    fake.idle = true;
    await sayPlateClear("a1-mini");
    expect((await db.machineJob.findUnique({ where: { id: next.id } }))!.status).toBe("PRINTING");
    expect(await told(next.id)).toBe(1);
    await db.outboxJob.deleteMany({ where: { kind: "push" } });
    await db.pushDevice.delete({ where: { id: device.id } });
  });
});

describe('"The plate is clear"', () => {
  const file = () => createUploadJob("a1-mini", "next.gcode.3mf", sliced(600));

  it("is saved for the next print, once, without asking the camera", async () => {
    fake.plateClear = false; // the camera disagrees
    expect(await sayPlateClear("a1-mini")).toMatchObject({ ok: true, saved: true });
    await approveJob((await file()).id, [0], { anyTime: true });
    expect(fake.started).toHaveLength(1);
    await db.machineJob.updateMany({ where: { status: "PRINTING" }, data: { status: "DONE" } });
    await approveJob((await file()).id, [0], { anyTime: true });
    expect(fake.started).toHaveLength(1);
  });

  it("starts a print that was waiting for it straight away", async () => {
    fake.plateClear = false;
    const job = await file();
    await approveJob(job.id, [0], { anyTime: true });
    expect(await sayPlateClear("a1-mini")).toMatchObject({ ok: true, saved: false, message: "Started next." });
    expect(fake.started).toHaveLength(1);
  });

  it("can't be pressed mid-print, and is forgotten if something else prints first", async () => {
    fake.plateClear = false;
    fake.idle = false;
    expect((await sayPlateClear("a1-mini")).ok).toBe(false);
    fake.idle = true;
    fake.job = "vase";
    await sayPlateClear("a1-mini");
    fake.idle = false; // started on the printer itself
    await machineTick();
    fake.idle = true;
    await approveJob((await file()).id, [0], { anyTime: true });
    // And if the site was off while it printed, the printer's last job gives it away.
    await sayPlateClear("a1-mini").then(() => db.machineJob.updateMany({ where: { status: "PRINTING" }, data: { status: "DONE" } }));
    fake.started = [];
    await sayPlateClear("a1-mini");
    fake.job = "a different print";
    await approveJob((await file()).id, [0], { anyTime: true });
    expect(fake.started).toEqual([]);
  });
});

describe("the line", () => {
  const add = (title: string, source: string, minute: number) => db.machineJob.create({ data: { printerId: "a1-mini", title, source, status: "WAITING", fileKey: "x", approvedAt: new Date(Date.UTC(2026, 0, 1, 0, minute)) } });
  const names = async () => (await waitingInLine()).map((j) => j.title);

  it("keeps your order, and new prints join by the usual rule", async () => {
    const luca = await add("Luca", "page", 0);
    const o1 = await add("O1", "order", 1);
    const o2 = await add("O2", "order", 2);
    expect(await names()).toEqual(["O1", "O2", "Luca"]);
    await moveInLine(luca.id, "up");
    expect(await names()).toEqual(["O1", "Luca", "O2"]);
    await moveInLine(luca.id, "first");
    await moveInLine(luca.id, "up"); // already first
    expect(await names()).toEqual(["Luca", "O1", "O2"]);
    await add("O3", "order", 3);
    await add("Sam", "page", 4);
    expect(await names()).toEqual(["Luca", "O1", "O2", "O3", "Sam"]);
    await moveInLine(o1.id, "down");
    await moveInLine(o2.id, "down");
    expect(await names()).toEqual(["Luca", "O1", "O2", "O3", "Sam"]);
    await db.machineJob.update({ where: { id: luca.id }, data: { status: "DONE" } });
    expect(await moveInLine(luca.id, "down")).toBe(false);
  });

  it("starts whatever you put first", async () => {
    const a = await createUploadJob("a1-mini", "a.gcode.3mf", sliced(600)), b = await createUploadJob("a1-mini", "b.gcode.3mf", sliced(600));
    fake.idle = false;
    await approveJob(a.id, [0], { anyTime: true });
    await approveJob(b.id, [0], { anyTime: true });
    await moveInLine(b.id, "up");
    fake.idle = true;
    await machineTick();
    expect(fake.started).toEqual([expect.objectContaining({ title: "b" })]);
  });
});

describe("when it should be done", () => {
  const j = (id: string, hours: number, more: object = {}) => ({ id, source: "page", printSeconds: hours * 3600, startAfter: null, anyTime: false, ...more });
  const at = (iso: string) => new Date(iso);
  const done = (f: ReturnType<typeof forecast>) => Object.fromEntries([...f].map(([id, t]) => [id, [t.startsAt.toISOString().slice(5, 16), t.doneAt.toISOString().slice(5, 16)]]));

  it("counts everything ahead of it, warming up and clearing the plate", () => {
    // Wednesday Dec 2, 1 pm in Victoria.
    expect(done(forecast([j("a", 1), j("b", 2)], at("2026-12-02T21:00:00Z")))).toEqual({ a: ["12-02T21:00", "12-02T22:10"], b: ["12-02T22:20", "12-03T00:30"] });
  });

  it("lets a shorter one go tonight when the first has to wait for morning", () => {
    const f = forecast([j("long", 6), j("short", 1), j("never", 20), j("unknown", 0)], at("2026-12-03T01:00:00Z"));
    expect(f.get("short")!.startsAt).toEqual(at("2026-12-03T01:00:00Z"));
    expect(f.get("long")!.startsAt).toEqual((checkWindow(6 * 3600, at("2026-12-03T02:00:00Z")) as { startAt: Date }).startAt);
    expect([...f.keys()]).toEqual(["short", "long"]);
  });

  it("keeps set times, and prints that may run any time ignore the cutoff", () => {
    const f = forecast([j("set", 1, { startAfter: at("2026-12-02T23:00:00Z") }), j("mine", 9, { anyTime: true })], at("2026-12-02T21:00:00Z"));
    expect(f.get("mine")!.startsAt).toEqual(at("2026-12-02T21:00:00Z"));
    expect(f.get("set")!.startsAt.getTime()).toBeGreaterThan(at("2026-12-03T06:00:00Z").getTime());
  });
});
