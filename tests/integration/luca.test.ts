/** Luca's page: login, links, files, and prints that keep to the shop's rules. Printer, camera, slicer and other sites are faked. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";

const fake = vi.hoisted(() => ({ idle: true, plateClear: true, started: [] as unknown[], sliced: [] as Record<string, unknown>[], seconds: 600, slots: [] as unknown[] }));
vi.mock("@/lib/bambu/printer", () => ({
  bambuSettings: () => ({ host: "x", serial: "x", code: "x" }),
  printerLive: async () => ({ configured: true, online: true, state: fake.idle ? "IDLE" : "RUNNING", percent: 40, remainingMin: 30, job: "CP-1 someone else", slots: fake.slots, loaded: null, printError: null, error: null, updatedAt: Date.now() }),
  isIdle: (l: { state: string }) => l.state === "IDLE",
  uploadToPrinter: async () => {},
  removeFromPrinter: async () => 0,
  startOnPrinter: async (_id: string, opts: unknown) => void fake.started.push(opts),
}));
vi.mock("@/lib/bambu/camera", () => ({ checkPlate: async () => (fake.plateClear ? { clear: true, changed: 0 } : { clear: false, changed: 0.2, reason: "Something is on it." }) }));
vi.mock("@/lib/bambu/slice", async (orig) => ({
  ...(await orig<typeof import("@/lib/bambu/slice")>()),
  slicerReady: () => true,
  sliceItem: async (_m: Uint8Array, item: Record<string, unknown>) => {
    fake.sliced.push(item);
    return zipSync({
      "Metadata/slice_info.config": strToU8(`<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="${fake.seconds}"/><filament id="1" type="${item.material}" color="#FFFFFF" used_g="5"/></plate></config>`),
      "Metadata/plate_1.gcode": strToU8("G28"),
    });
  },
}));

const { db } = await import("@/lib/db");
const auth = await import("@/lib/luca/auth");
const { isPublicAddress, checkUrl } = await import("@/lib/luca/fetch");
const { modelFromLink, pickInstance } = await import("@/lib/luca/links");
const { prepare, printIt, lucaStatus, removeIt } = await import("@/lib/luca/prints");
const statusRoute = await import("@/app/api/luca/status/route");
const modelRoute = await import("@/app/api/luca/model/route");
const printRoute = await import("@/app/api/luca/print/route");
const cancelRoute = await import("@/app/api/luca/cancel/route");

const cube = (mm: number) => {
  const p = [[0, 0, 0], [mm, 0, 0], [0, mm, 0], [0, 0, mm]];
  const tri = (a: number, b: number, c: number) => `facet normal 0 0 0\nouter loop\n${[a, b, c].map((i) => `vertex ${p[i].join(" ")}`).join("\n")}\nendloop\nendfacet`;
  return strToU8(`solid t\n${[tri(0, 2, 1), tri(0, 1, 3), tri(0, 3, 2), tri(1, 2, 3)].join("\n")}\nendsolid t\n`);
};
const slot = (index: number, type: string, color: string) => ({ index, label: `Slot ${index + 1}`, type, color, name: type, remain: null, empty: false });
const opts = { slot: 1, scale: 100, supports: null };
const ready = async (id: string) => vi.waitFor(async () => expect((await db.machineJob.findUnique({ where: { id } }))!.status).toBe("READY"));
const make = async (o: Partial<typeof opts> = {}) => {
  const r = await prepare({ name: "dragon.stl", bytes: cube(20) }, { ...opts, ...o });
  if (!("jobId" in r)) throw new Error("no job");
  await ready(r.jobId);
  return r.jobId;
};

beforeEach(async () => {
  vi.useRealTimers();
  Object.assign(fake, { idle: true, plateClear: true, started: [], sliced: [], seconds: 600, slots: [slot(0, "PETG", "#111111"), slot(1, "PLA", "#7B3FB8"), slot(2, "PLA", "#FFFFFF")] });
  await db.machineJob.deleteMany({});
});

describe("getting in", () => {
  it("is shut until a password is set, and a new password logs everyone out", async () => {
    expect(await auth.checkLucaPassword("")).toBe(false);
    expect(await auth.validLucaSession(await auth.lucaSession())).toBe(false);
    await auth.setLucaPassword("first test password");
    expect(await auth.checkLucaPassword("nope")).toBe(false);
    expect(await auth.checkLucaPassword("first test password")).toBe(true);
    const session = await auth.lucaSession();
    expect(await auth.validLucaSession(session)).toBe(true);
    expect(await auth.validLucaSession(session.replace(/^\d/, "9"))).toBe(false);
    await auth.setLucaPassword("second test password");
    expect(await auth.validLucaSession(session)).toBe(false);
  });

  it("every route needs the login", async () => {
    const req = () => new Request("https://x.test/", { method: "POST", body: "{}" });
    for (const r of [statusRoute.GET(new Request("https://x.test/")), modelRoute.POST(req()), printRoute.POST(req()), cancelRoute.POST(req())]) expect((await r).status).toBe(401);
  });
});

describe("links", () => {
  it("never reaches the home network", () => {
    for (const ip of ["10.0.0.51", "127.0.0.1", "192.168.1.1", "172.18.0.3", "169.254.169.254", "100.64.0.1", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.51", "64:ff9b::a00:33", "0.0.0.0"]) expect(isPublicAddress(ip), ip).toBe(false);
    for (const ip of ["1.1.1.1", "2606:4700::1111"]) expect(isPublicAddress(ip), ip).toBe(true);
    for (const u of ["http://example.com/a.stl", "https://10.0.0.51/a.stl", "https://[::1]/a.stl", "https://0x7f.1/", "https://example.com:8883/", "file:///etc/passwd", "https://u:p@example.com/"]) expect(() => checkUrl(u), u).toThrow();
  });

  it("downloads a MakerWorld model logged in, sending the login only to the API", async () => {
    const calls: { url: string; auth?: string }[] = [];
    const get = (async (u: string | URL, o?: { headers?: Record<string, string> }) => {
      const url = String(u);
      calls.push({ url, auth: o?.headers?.Authorization });
      const body = url.includes("/design/") ? JSON.stringify({ title: "Cute Dragon", defaultInstanceId: 7, instances: [{ id: 7, profileId: 70 }, { id: 8, profileId: 80 }] }) : url.includes("/instance/") ? JSON.stringify({ name: "x.3mf", url: "https://files.example.com/x.3mf" }) : "bytes";
      return { status: 200, type: "", name: null, body: strToU8(body), url };
    }) as unknown as Parameters<typeof modelFromLink>[2];
    const f = await modelFromLink("https://makerworld.com/en/models/123-cute-dragon?from=search#profileId-8", "tok", get);
    expect(f.name).toBe("Cute Dragon.3mf");
    expect(calls.map((c) => c.auth)).toEqual([undefined, "Bearer tok", undefined]);
    expect(calls[1].url).toContain("/instance/8/");
    await expect(modelFromLink("https://makerworld.com/en/models/123", null, get)).rejects.toThrow(/connected/);
    await expect(modelFromLink("https://www.printables.com/model/3161-3d-benchy", null, get)).rejects.toThrow(/Printables/);
  });

  it("prefers a profile made for the A1 Mini", () => {
    const mini = { id: 2, extention: { modelInfo: { compatibility: { devModelName: "N1" } } } };
    expect(pickInstance({ defaultInstanceId: 1, instances: [{ id: 1 }, mini] }, null)?.id).toBe(2);
    expect(pickInstance({ defaultInstanceId: 1, instances: [{ id: 1 }, mini] }, "1")?.id).toBe(1);
  });
});

describe("printing", () => {
  it("slices for the spool's material and prints in the colour picked", async () => {
    const id = await make();
    expect(fake.sliced[0]).toMatchObject({ material: "PLA", supports: false });
    await printIt(id, 2, "#FFFFFF").catch(() => {});
    const job = (await db.machineJob.findUnique({ where: { id } }))!;
    expect(JSON.parse(job.amsMapping!)).toEqual([2]);
    expect(job.title).toBe("Luca: dragon");
  });

  it("won't print on the wrong material, or on a spool that was swapped", async () => {
    const id = await make();
    await expect(printIt(id, 0, "#111111")).rejects.toThrow(/sliced for PLA/);
    await expect(printIt(id, 1, "#000000")).rejects.toThrow(/just changed/);
    expect(fake.started).toEqual([]);
  });

  it("waits for a clear plate, and keeps to the cutoff at night", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T20:00:00Z") }); // noon
    fake.plateClear = false;
    const a = await make();
    await printIt(a, 1, "#7B3FB8");
    expect(fake.started).toEqual([]);
    expect((await lucaStatus()).jobs[0].text).toMatch(/plate/);
    fake.plateClear = true;
    vi.setSystemTime(new Date("2026-12-30T06:00:00Z")); // 10 pm
    const b = await make();
    await printIt(b, 1, "#7B3FB8");
    expect(fake.started).toEqual([]);
    expect((await db.machineJob.findUnique({ where: { id: b } }))!.startAfter).not.toBeNull();
    vi.setSystemTime(new Date("2026-12-30T20:00:00Z"));
    const c = await make();
    await printIt(c, 1, "#7B3FB8");
    expect(fake.started).toHaveLength(1);
  });

  it("only touches Luca's own prints and doesn't show anyone else's", async () => {
    const other = await db.machineJob.create({ data: { printerId: "a1-mini", title: "CP-9 secret.stl", source: "order", status: "WAITING", amsMapping: "[0]" } });
    await expect(removeIt(other.id)).rejects.toThrow();
    fake.idle = false;
    const st = await lucaStatus();
    expect(st.printer).toBe("busy");
    expect(JSON.stringify(st)).not.toMatch(/CP-/);
  });

  it("asks which model in a zip, and says how big it can go", async () => {
    const zip = { name: "pack.zip", bytes: zipSync({ "a/head.stl": cube(10), "a/tail.stl": cube(10), "readme.txt": strToU8("hi") }) };
    expect(await prepare(zip, opts)).toEqual({ choose: "file", options: ["a/head.stl", "a/tail.stl"] });
    expect(await prepare(zip, { ...opts, pick: "a/tail.stl" })).toHaveProperty("jobId");
    await expect(prepare({ name: "big.stl", bytes: cube(350) }, opts)).rejects.toThrow(/50%/);
  });
});
