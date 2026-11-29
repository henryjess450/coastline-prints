/** On-demand printing: approve → window → clear plate → start. The printer and camera are faked. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

const fake = vi.hoisted(() => ({ idle: true, plateClear: true, started: [] as unknown[] }));
vi.mock("@/lib/bambu/printer", () => ({
  bambuSettings: () => ({ host: "x", serial: "x", code: "x" }),
  printerLive: async () => ({ configured: true, online: true, state: fake.idle ? "IDLE" : "RUNNING", percent: 0, remainingMin: 0, job: "", slots: [], loaded: null, error: null, updatedAt: Date.now() }),
  isIdle: (l: { state: string }) => l.state === "IDLE",
  uploadToPrinter: async () => {},
  removeFromPrinter: async () => 0,
  startOnPrinter: async (_id: string, opts: unknown) => void fake.started.push(opts),
}));
vi.mock("@/lib/bambu/camera", () => ({ checkPlate: async () => (fake.plateClear ? { clear: true, changed: 0 } : { clear: false, changed: 0.2, reason: "Something is on it." }) }));

const { db } = await import("@/lib/db");
const { approveJob, createUploadJob } = await import("@/lib/bambu/jobs");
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
