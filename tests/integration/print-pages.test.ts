/** Print pages: login, links, files, limits, progress, and prints that keep to the shop's rules. Printer, camera, slicer and other sites are faked. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";

const fake = vi.hoisted(() => ({ finished: false, idle: true, plateClear: true, started: [] as unknown[], sliced: [] as Record<string, unknown>[], seconds: 600, hold: null as Promise<void> | null, slots: [] as unknown[] }));
vi.mock("@/lib/bambu/printer", () => ({
  bambuSettings: () => ({ host: "x", serial: "x", code: "x" }),
  printerLive: async () => ({ configured: true, online: true, state: fake.finished ? "FINISH" : fake.idle ? "IDLE" : "RUNNING", percent: 40, remainingMin: 30, job: "CP-1 someone else", slots: fake.slots, loaded: null, printError: null, error: null, updatedAt: Date.now() }),
  isIdle: (l: { state: string }) => l.state === "IDLE",
  uploadToPrinter: async () => {},
  removeFromPrinter: async () => 0,
  sentSoFar: () => null,
  startOnPrinter: async (_id: string, opts: unknown) => void fake.started.push(opts),
}));
vi.mock("@/lib/bambu/camera", () => ({ snapshot: async () => Buffer.from([0xff, 0xd8, 9]), checkPlate: async () => (fake.plateClear ? { clear: true, changed: 0 } : { clear: false, changed: 0.2, reason: "Something is on it." }) }));
const photo = { id: 7, jpg: Buffer.from([0xff, 0xd8, 1]) };
vi.mock("@/lib/bambu/live-camera", () => ({ livePhoto: () => photo }));
vi.mock("@/lib/bambu/slice", async (orig) => ({
  ...(await orig<typeof import("@/lib/bambu/slice")>()),
  slicerReady: () => true,
  sliceColours: async (model: Uint8Array, spools: { material: string; color: string }[]) => {
    fake.sliced.push({ model, spools });
    const filaments = spools.map((s, i) => `<filament id="${i + 1}" type="${s.material}" color="${s.color}" used_g="5"/>`).join("");
    return zipSync({ "Metadata/slice_info.config": strToU8(`<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="600"/>${filaments}</plate></config>`), "Metadata/plate_1.gcode": strToU8("G28") });
  },
  sliceItem: async (_m: Uint8Array, item: Record<string, unknown>, onPart?: (p: number) => void) => {
    onPart?.(0.5);
    if (fake.hold) await fake.hold;
    fake.sliced.push(item);
    return zipSync({
      "Metadata/slice_info.config": strToU8(`<config><plate><metadata key="index" value="1"/><metadata key="prediction" value="${fake.seconds}"/><filament id="1" type="${item.material}" color="#FFFFFF" used_g="5"/></plate></config>`),
      "Metadata/plate_1.gcode": strToU8("G28"),
    });
  },
}));

const { db } = await import("@/lib/db");
const auth = await import("@/lib/pages/auth");
const { isPublicAddress, checkUrl } = await import("@/lib/pages/fetch");
const { modelFromLink, pickInstance, pickVersion } = await import("@/lib/pages/links");
const { overLimit, usage } = await import("@/lib/pages/limits");
const { startRun, viewRun } = await import("@/lib/pages/runs");
const progressRoute = await import("@/app/api/for/[slug]/progress/route");
const wishRoute = await import("@/app/api/for/[slug]/wish/route");
const { addWish, removeWishes, wishesOf } = await import("@/lib/pages/wishes");
const { previewMesh } = await import("@/lib/pages/mesh");
const { machineTick, sayPlateClear } = await import("@/lib/bambu/jobs");
const { prepare, printIt, pageStatus, removeIt } = await import("@/lib/pages/prints");
const statusRoute = await import("@/app/api/for/[slug]/status/route");
const modelRoute = await import("@/app/api/for/[slug]/start/route");
const printRoute = await import("@/app/api/for/[slug]/print/route");
const cancelRoute = await import("@/app/api/for/[slug]/cancel/route");

const { recolour } = await import("@/lib/model/recolour");
const { parse3mf } = await import("@/lib/model/threemf");
const sharp = (await import("sharp")).default;
const { getStorage } = await import("@/lib/storage");
const { pictureIn } = await import("@/lib/bambu/job-photo");
const jobPhotoRoute = await import("@/app/api/admin/printing/photo/route");
const colourRoute = await import("@/app/api/for/[slug]/colour/route");
const { closeLoadedColours, openColourRequests } = await import("@/lib/pages/colours");
const emailRoute = await import("@/app/api/for/[slug]/email/route");
const watchRoute = await import("@/app/api/watch/[token]/route");
const photoRoute = await import("@/app/api/watch/[token]/photo/route");
const { emailWatch } = await import("@/lib/pages/watch");
const { buildColourInEmail, buildFinishedEmail, buildWatchEmail } = await import("@/lib/pages/watch-email");

const cube = (mm: number) => {
  const p = [[0, 0, 0], [mm, 0, 0], [0, mm, 0], [0, 0, mm]];
  const tri = (a: number, b: number, c: number) => `facet normal 0 0 0\nouter loop\n${[a, b, c].map((i) => `vertex ${p[i].join(" ")}`).join("\n")}\nendloop\nendfacet`;
  return strToU8(`solid t\n${[tri(0, 2, 1), tri(0, 1, 3), tri(0, 3, 2), tri(1, 2, 3)].join("\n")}\nendsolid t\n`);
};
const slot = (index: number, type: string, color: string) => ({ index, label: `Slot ${index + 1}`, type, color, name: type, remain: null, empty: false });
const PURPLE = "#7B3FB8";
const opts = { slot: 1, color: PURPLE as string | null, scale: 100, supports: null };
type Page = NonNullable<Awaited<ReturnType<typeof auth.openPage>>>;
let page: Page;
const limits = async (l: { maxPrints?: number | null; maxPerMonth?: number | null }) => (page = await db.printPage.update({ where: { id: page.id }, data: l }));
const job = async (id: string) => (await db.machineJob.findUnique({ where: { id } }))!;
/** A sliced print that hasn't been told to go (its colour "changed" on the way). */
const make = async () => {
  const r = await prepare(page, { name: "dragon.stl", bytes: cube(20) }, { ...opts, color: "#000001" });
  if (!("jobId" in r)) throw new Error("no job");
  await vi.waitFor(async () => expect((await job(r.jobId)).status).toBe("READY"));
  return r.jobId;
};

beforeEach(async () => {
  vi.useRealTimers();
  Object.assign(fake, { idle: true, plateClear: true, started: [], sliced: [], seconds: 600, hold: null as Promise<void> | null, slots: [slot(0, "PETG", "#111111"), slot(1, "PLA", "#7B3FB8"), slot(2, "PLA", "#FFFFFF")] });
  await db.machineJob.deleteMany({});
  await db.printPage.deleteMany({});
  page = await db.printPage.create({ data: { slug: "sam", name: "Sam" } });
});

describe("getting in", () => {
  it("is shut until a password is set, and a new password logs everyone out", async () => {
    expect(auth.checkPagePassword(page, "")).toBe(false);
    expect(auth.validPageSession(page, auth.pageSession(page))).toBe(false);
    await auth.setPagePassword(page.id, "first test password");
    page = (await auth.openPage("sam"))!;
    expect(auth.checkPagePassword(page, "nope")).toBe(false);
    expect(auth.checkPagePassword(page, "first test password")).toBe(true);
    const session = auth.pageSession(page);
    expect(auth.validPageSession(page, session)).toBe(true);
    expect(auth.validPageSession(page, session.replace(/^\d/, "9"))).toBe(false);
    await auth.setPagePassword(page.id, "second test password");
    expect(auth.validPageSession((await auth.openPage("sam"))!, session)).toBe(false);
  });

  it("one page's login doesn't open another, and a page that's off opens for nobody", async () => {
    await auth.setPagePassword(page.id, "first test password");
    page = (await auth.openPage("sam"))!;
    const other = await db.printPage.create({ data: { slug: "alex", name: "Alex", salt: page.salt, hash: page.hash } });
    const as = (p: Page, token: string) => new Request("https://x.test/", { headers: { cookie: `${auth.pageCookie(p)}=${token}` } });
    expect((await auth.requestPage(as(page, auth.pageSession(page)), "sam"))?.id).toBe(page.id);
    expect(await auth.requestPage(as(page, auth.pageSession(page)), "alex")).toBeNull();
    expect(await auth.requestPage(as(other, auth.pageSession(page)), "alex")).toBeNull();
    await db.printPage.update({ where: { id: page.id }, data: { active: false } });
    expect(await auth.requestPage(as(page, auth.pageSession(page)), "sam")).toBeNull();
  });

  it("every route needs the login", async () => {
    const ctx = { params: Promise.resolve({ slug: "sam" }) };
    const get = () => new Request("https://x.test/");
    const send = () => new Request("https://x.test/", { method: "POST", body: "{}" });
    for (const r of [statusRoute.GET(get(), ctx), progressRoute.GET(get(), ctx), modelRoute.POST(send(), ctx), printRoute.POST(send(), ctx), cancelRoute.POST(send(), ctx), emailRoute.POST(send(), ctx)]) expect((await r).status).toBe(401);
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

  it("takes the multicolour version of a listing, unless told otherwise", async () => {
    const version = (id: number, colours: string[], dev = "N1", printCount = 0) => ({ id, profileId: id * 10, title: `v${id}`, printCount, extention: { modelInfo: { compatibility: { devModelName: dev }, plates: [{ index: 1, filaments: colours.map((color) => ({ type: "PLA", color })) }] } } });
    const d = { defaultInstanceId: 1, instances: [version(1, ["#FFFFFF"]), version(2, ["#1", "#2", "#3", "#4", "#5"], "N1", 900), version(3, ["#1", "#2"], "N1", 5), version(4, ["#1", "#2"], "N1", 50), version(5, ["#1", "#2"], "C11", 999)] };
    expect(pickVersion(d, null)).toMatchObject({ inst: { id: 4 }, usual: { id: 1 } });
    expect(pickVersion(d, "10").inst?.id).toBe(4); // every link has the default's number
    expect(pickVersion({ ...d, defaultInstanceId: 3 }, "10")).toMatchObject({ inst: { id: 1 } }); // they picked this one
    expect(pickVersion({ ...d, defaultInstanceId: 3 }, null).usual).toBeUndefined();

    const part = (filament: number, x: number) => ({ item: 0, vertices: Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), triangles: Uint32Array.from([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]), paint: Array(4).fill(null), transform: [1, 0, 0, 0, 1, 0, 0, 0, 1, x, 0, 0], filament, kind: "normal_part" });
    const two = recolour([part(1, 0), part(2, 20)], (n) => n, 1, "two"), one = recolour([part(1, 0)], (n) => n, 1, "one");
    const site = (files: Record<string, Uint8Array>) => (async (u: string | URL) => {
      const url = String(u), id = /instance\/(\d+)\//.exec(url)?.[1] ?? /f\/(\d+)/.exec(url)?.[1];
      return { status: 200, type: "", name: null, url, body: url.includes("/design/") ? strToU8(JSON.stringify({ title: "Dragon", ...d })) : url.includes("/instance/") ? strToU8(JSON.stringify({ name: "x.3mf", url: `https://files.example.com/f/${id}` })) : files[id!] };
    }) as unknown as Parameters<typeof modelFromLink>[2];
    const link = "https://makerworld.com/en/models/123#profileId-10";
    const f = await modelFromLink(link, "tok", site({ 4: two, 1: one }));
    expect(f).toMatchObject({ bytes: two, swapped: { using: "v4", usual: "1" } });
    expect(await prepare(page, f, opts)).toMatchObject({ choose: "colours", instead: { using: "v4", version: "1" } });
    expect(await modelFromLink(link, "tok", site({ 4: two, 1: one }), undefined, "1")).toMatchObject({ bytes: one, swapped: undefined });
    // Its colours only change partway up, which can't be printed: the usual one after all.
    expect(await modelFromLink(link, "tok", site({ 4: one, 1: two }))).toMatchObject({ bytes: two, swapped: undefined });

    const zip = { name: "all.zip", bytes: zipSync({ "a.stl": cube(20), "one.3mf": one, "two.3mf": two }) };
    expect(await prepare(page, zip, opts)).toMatchObject({ choose: "colours", instead: { using: "two.3mf", files: ["one.3mf", "two.3mf", "a.stl"] } });
    expect(await prepare(page, { name: "b.zip", bytes: zipSync({ "a.stl": cube(20), "one.3mf": one }) }, opts)).toEqual({ choose: "file", options: ["one.3mf", "a.stl"] });
  });
  it("prefers a profile made for the A1 Mini", () => {
    const mini = { id: 2, extention: { modelInfo: { compatibility: { devModelName: "N1" } } } };
    expect(pickInstance({ defaultInstanceId: 1, instances: [{ id: 1 }, mini] }, null)?.id).toBe(2);
    expect(pickInstance({ defaultInstanceId: 1, instances: [{ id: 1 }, mini] }, "1")?.id).toBe(1);
  });
});

describe("printing", () => {
  it("slices for the spool's material and prints in the colour picked, saying how it's going", async () => {
    let go = () => {};
    fake.hold = new Promise<void>((r) => (go = r));
    const report = startRun("run-12345678", page.id);
    const r = await prepare(page, { name: "dragon.stl", bytes: cube(20) }, opts, report);
    await vi.waitFor(() => expect(viewRun("run-12345678", page.id)).toEqual({ stage: "slice", percent: 55, message: null }));
    expect(viewRun("run-12345678", "someone-else")).toBeNull();
    go();
    await vi.waitFor(() => expect(viewRun("run-12345678", page.id)?.stage).toBe("done"));
    expect(viewRun("run-12345678", page.id)?.percent).toBe(100);
    expect(fake.sliced[0]).toMatchObject({ material: "PLA", supports: false });
    const j = await job((r as { jobId: string }).jobId);
    expect(JSON.parse(j.amsMapping!)).toEqual([1]);
    expect(j).toMatchObject({ title: "Sam: dragon", source: "page", pageId: page.id });
  });

  it("won't print on the wrong material, or on a spool that was swapped", async () => {
    const id = await make();
    await expect(printIt(page, id, 0, "#111111")).rejects.toThrow(/sliced for PLA/);
    await expect(printIt(page, id, 1, "#000000")).rejects.toThrow(/just changed/);
    expect(fake.started).toEqual([]);
  });

  it("waits for a clear plate, and keeps to the cutoff at night", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-29T20:00:00Z") }); // noon
    fake.plateClear = false;
    await printIt(page, await make(), 1, PURPLE);
    expect(fake.started).toEqual([]);
    expect((await pageStatus(page)).jobs[0].text).toMatch(/plate/);
    fake.plateClear = true;
    vi.setSystemTime(new Date("2026-12-30T06:00:00Z")); // 10 pm
    const b = await make();
    await printIt(page, b, 1, PURPLE);
    expect(fake.started).toEqual([]);
    expect((await job(b)).startAfter).not.toBeNull();
    vi.setSystemTime(new Date("2026-12-30T20:00:00Z"));
    await printIt(page, await make(), 1, PURPLE);
    expect(fake.started).toHaveLength(1);
  });

  it("is done by the 9:15 pm curfew, or waits for morning", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T05:00:00Z") }); // 9:00 pm; 20 min with the buffer
    const id = await make();
    await printIt(page, id, 1, PURPLE);
    expect(fake.started).toEqual([]);
    expect((await job(id)).startAfter?.toISOString()).toBe("2026-12-30T15:30:00.000Z"); // 7:30 am
    vi.setSystemTime(new Date("2026-12-31T04:50:00Z")); // 8:50 pm
    await printIt(page, await make(), 1, PURPLE);
    expect(fake.started).toHaveLength(1);
  });

  it("shows their name on the printer and tells your phone", async () => {
    await db.pushDevice.create({ data: { endpoint: "https://push.test/x", p256dh: "k", auth: "a", label: "iPhone" } });
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T20:00:00Z") });
    const pushes = async () => (await db.outboxJob.findMany({ where: { kind: "push" }, orderBy: { createdAt: "asc" } })).map((j) => (JSON.parse(j.payload) as { message: { title: string; body: string } }).message);
    fake.plateClear = false;
    const id = await make();
    await printIt(page, id, 1, PURPLE);
    expect((await pushes()).at(-1)).toMatchObject({ title: `${page.name} sent a print`, body: "dragon. Waiting for a clear plate." });
    fake.plateClear = true;
    await sayPlateClear("a1-mini");
    expect(fake.started).toEqual([expect.objectContaining({ title: expect.stringMatching(/ · dragon$/) })]);
    expect((await pushes()).some((m) => m.title === `${page.name} is printing` && /^dragon\. Done around /.test(m.body))).toBe(true);
    await db.outboxJob.deleteMany({ where: { kind: "push" } });
    await db.pushDevice.deleteMany({});
  });

  it("emails them when a print that waited starts, with the live link, but not one that starts right away", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T20:00:00Z") });
    page = await db.printPage.update({ where: { id: page.id }, data: { email: "sam@example.com" } });
    const mails = (id: string) => db.outboxJob.count({ where: { dedupeKey: `print-started:${id}` } });
    const now = await make();
    await printIt(page, now, 1, PURPLE);
    expect((await job(now)).status).toBe("PRINTING");
    expect(await mails(now)).toBe(0);

    // The next one is behind it: nothing yet, then an email when its turn comes.
    const next = await make();
    await printIt(page, next, 1, PURPLE);
    expect((await job(next)).status).toBe("WAITING");
    // 30 minutes left on the first, 10 to clear it, then its own 10 and 10 to warm up.
    fake.idle = false;
    expect((await pageStatus(page)).jobs.find((j) => j.id === next)?.doneAround).toBe("1:00 pm");
    fake.idle = true;
    expect(await mails(next)).toBe(0);
    await db.machineJob.update({ where: { id: now }, data: { status: "DONE" } });
    vi.setSystemTime(new Date("2026-12-30T20:30:00Z"));
    await sayPlateClear("a1-mini");
    expect((await job(next)).status).toBe("PRINTING");
    expect(await mails(next)).toBe(1);
    const mail = (await buildWatchEmail(next, true))!;
    expect(mail).toMatchObject({ to: "sam@example.com", subject: "dragon just started printing" });
    expect(mail.html).toContain(`/watch/${auth.watchToken(next)}`);
    await db.machineJob.update({ where: { id: next }, data: { status: "CANCELLED" } });
    expect(await buildWatchEmail(next, true)).toBeNull();

    // Finished: an email with the camera's photo.
    await db.machineJob.update({ where: { id: next }, data: { status: "PRINTING", startedAt: new Date() } });
    expect(await buildFinishedEmail(next)).toBeNull();
    fake.finished = true;
    vi.setSystemTime(new Date("2026-12-30T21:00:00Z"));
    await machineTick();
    fake.finished = false;
    expect((await job(next)).status).toBe("DONE");
    expect(await db.outboxJob.count({ where: { dedupeKey: `print-finished:${next}` } })).toBe(1);
    const done = (await buildFinishedEmail(next))!;
    expect(done).toMatchObject({ to: "sam@example.com", subject: "dragon is done!", attachments: [{ cid: "finished", content: Buffer.from([0xff, 0xd8, 9]) }] });
    expect(done.html).toContain("cid:finished");
  });

  it("counts filament while it prints, and keeps what a stopped print used", async () => {
    const add = (status: string, grams: number, printedPercent: number | null) =>
      db.machineJob.create({ data: { printerId: "a1-mini", title: "x", source: "page", pageId: page.id, status, grams, printedPercent, filaments: JSON.stringify([{ id: 1, type: "PLA", color: "#FFFFFF", grams }]), startedAt: new Date(), finishedAt: status === "PRINTING" ? null : new Date() } });
    await add("DONE", 10, 97);
    await add("CANCELLED", 100, 25);
    await add("CANCELLED", 100, null); // stopped before this was counted
    expect(await usage(page)).toMatchObject({ grams: 35, gramsThisMonth: 35 });
    await add("PRINTING", 50, 10);
    // Getting ready: the printer still shows the last print's percent, so go by what's saved.
    expect(await usage(page)).toMatchObject({ grams: 40, gramsThisMonth: 40 });
    fake.idle = false; // printing, 40% done
    expect(await usage(page)).toMatchObject({ grams: 55, gramsThisMonth: 55 });
    expect((await pageStatus(page)).usage.grams).toBe(55);
  });

  it("only touches the page's own prints and doesn't show anyone else's", async () => {
    const other = await db.printPage.create({ data: { slug: "alex", name: "Alex" } });
    const theirs = await db.machineJob.create({ data: { printerId: "a1-mini", title: "Alex: secret", source: "page", pageId: other.id, status: "WAITING", amsMapping: "[0]" } });
    await db.machineJob.create({ data: { printerId: "a1-mini", title: "CP-9 secret.stl", source: "order", status: "WAITING", amsMapping: "[0]" } });
    await expect(removeIt(page, theirs.id)).rejects.toThrow();
    fake.idle = false;
    const st = await pageStatus(page);
    expect(st.printer).toBe("busy");
    expect(JSON.stringify(st)).not.toMatch(/CP-|secret/);
  });

  it("asks which model in a zip, and says how big it can go", async () => {
    const zip = { name: "pack.zip", bytes: zipSync({ "a/head.stl": cube(10), "a/tail.stl": cube(10), "readme.txt": strToU8("hi") }) };
    expect(await prepare(page, zip, opts)).toEqual({ choose: "file", options: ["a/head.stl", "a/tail.stl"] });
    expect(await prepare(page, zip, { ...opts, pick: "a/tail.stl" })).toHaveProperty("jobId");
    await expect(prepare(page, { name: "big.stl", bytes: cube(350) }, opts)).rejects.toThrow(/50%/);
  });
});

describe("saved links", () => {
  const as = (body: unknown, login = true) => wishRoute.POST(new Request("http://x", { method: "POST", headers: login ? { cookie: `${auth.pageCookie(page)}=${auth.pageSession(page)}` } : {}, body: JSON.stringify(body) }), { params: Promise.resolve({ slug: page.slug }) });
  beforeEach(async () => {
    await db.printWish.deleteMany();
    await auth.setPagePassword(page.id, "a good password");
    page = (await auth.openPage(page.slug))!;
  });

  it("keeps the name and photo from MakerWorld, and the name in any other link", async () => {
    const pic = new Uint8Array(await sharp({ create: { width: 900, height: 600, channels: 3, background: "#7b3fb8" } }).png().toBuffer());
    const get = (async (u: string | URL) => ({ status: 200, type: "", name: null, url: String(u), body: String(u).includes("/design/") ? strToU8(JSON.stringify({ title: "Cute Dragon", coverUrl: "https://pics.example.com/a.png" })) : pic })) as unknown as Parameters<typeof addWish>[2];
    await addWish(page, "makerworld.com/en/models/123-cute-dragon", get);
    await addWish(page, "https://www.printables.com/model/3161-3d-benchy", get);
    const list = (await pageStatus(page)).wishes;
    expect(list.map((w) => [w.title, w.site, w.photo]).sort()).toEqual([["3d benchy", "printables.com", false], ["Cute Dragon", "makerworld.com", true]]);
    await expect(addWish(page, "https://makerworld.com/en/models/123-cute-dragon", get)).rejects.toThrow(/already/);
    const photo = (id: string, cookie = `${auth.pageCookie(page)}=${auth.pageSession(page)}`) => wishRoute.GET(new Request(`http://x?id=${id}`, { headers: { cookie } }), { params: Promise.resolve({ slug: page.slug }) });
    const dragon = list.find((w) => w.photo)!.id;
    expect((await photo(dragon)).headers.get("content-type")).toBe("image/webp");
    expect((await photo(dragon, "")).status).toBe(401);
    expect((await as({ remove: dragon })).status).toBe(200);
    expect((await photo(dragon)).status).toBe(404);
  });

  it("needs a login, a real link, and only touches your own", async () => {
    expect((await as({ link: "https://example.com/a.stl" }, false)).status).toBe(401);
    expect((await as({ link: "" })).status).toBe(400);
    expect((await as({ link: "http://127.0.0.1/x" })).status).toBe(400);
    expect((await as({ link: "https://example.com/files/desk-clip.stl" })).status).toBe(200);
    const [w] = await wishesOf(page.id);
    expect(w.title).toBe("Desk clip");
    await removeWishes({ pageId: "someone-else", id: w.id });
    expect(await wishesOf(page.id)).toHaveLength(1);
  });
});

describe("looking at it in 3D", () => {
  it("shows a one-colour model without printing it", async () => {
    const before = await db.machineJob.count();
    const r = await prepare(page, { name: "cube.stl", bytes: cube(20) }, { ...opts, look: true });
    if (!("choose" in r) || r.choose !== "look") throw new Error();
    expect(r.mesh.mm).toEqual([20, 20, 20]);
    const at = Buffer.from(r.mesh.parts[0].at, "base64");
    expect(at.byteLength).toBe(4 * 18);
    expect([...new Uint16Array(Uint8Array.from(at).buffer)].filter((v) => v === 65535)).toHaveLength(9);
    expect(await db.machineJob.count()).toBe(before);
    expect(fake.sliced).toEqual([]);
  });

  it("keeps big models small enough for a phone, and still the right shape", () => {
    // A bumpy 500 × 500 sheet: half a million triangles.
    const p: number[] = [], z = (x: number, y: number) => Math.sin(x / 40) * Math.cos(y / 40) * 20;
    for (let x = 0; x < 500; x++) for (let y = 0; y < 500; y++) for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) p.push(x + i, y + j, z(x + i, y + j));
    const m = previewMesh(Float32Array.from(p));
    const tris = Buffer.from(m.parts[0].at, "base64").byteLength / 18;
    expect(tris).toBeGreaterThan(20_000);
    expect(tris).toBeLessThanOrEqual(100_000);
    expect(m.mm[0]).toBe(500);
  });
});

describe("asking for a colour", () => {
  const ask = async (body: unknown, login = true) => colourRoute.POST(new Request("http://x", { method: "POST", headers: login ? { cookie: `${auth.pageCookie(page)}=${auth.pageSession(page)}` } : {}, body: JSON.stringify(body) }), { params: Promise.resolve({ slug: page.slug }) });
  beforeEach(async () => {
    await db.colourRequest.deleteMany();
    await auth.setPagePassword(page.id, "a good password");
    page = (await auth.openPage(page.slug))!;
  });

  it("offers the shop's colours that aren't loaded, tells you, and shows your answer", async () => {
    const before = (await pageStatus(page)).ask;
    expect(before.choices.map((c) => c.id)).toContain("PLA:dark-blue");
    expect(before.choices.map((c) => c.id)).not.toContain("PLA:purple"); // in the AMS
    await db.pushDevice.create({ data: { endpoint: "https://push.example/colour", p256dh: "x", auth: "x", label: "Test" } });
    expect((await ask({ colour: "PLA:dark-blue" })).status).toBe(200);
    const sent = await db.outboxJob.findFirst({ where: { dedupeKey: { startsWith: "colour:" } } });
    expect(sent?.payload).toContain("Dark Blue PLA");
    await db.pushDevice.deleteMany();
    await db.outboxJob.deleteMany();
    const [r] = await openColourRequests();
    expect(r).toMatchObject({ who: page.name, name: "Dark Blue PLA", hex: "#1f3b8f" });
    await db.colourRequest.update({ where: { id: r.id }, data: { status: "NO" } });
    expect((await pageStatus(page)).ask.asked).toMatchObject([{ name: "Dark Blue PLA", status: "NO" }]);
  });

  it("goes away by itself once the colour is in the AMS", async () => {
    await ask({ colour: "PLA:dark-blue" });
    await ask({ colour: "PLA:orange" });
    await closeLoadedColours("a1-mini");
    expect((await pageStatus(page)).ask.asked).toHaveLength(2);
    const before = fake.slots;
    fake.slots = [...before, slot(3, "PLA", "#1f3b8f")];
    await closeLoadedColours("a1-mini");
    expect((await openColourRequests()).map((r) => r.name)).toEqual(["Orange PLA"]);
    expect((await pageStatus(page)).ask.asked).toMatchObject([{ name: "Orange PLA", status: "OPEN" }]);
    fake.slots = before;
    // And they hear about it, once.
    const done = (await db.colourRequest.findFirst({ where: { status: "DONE" } }))!;
    expect(await db.outboxJob.count({ where: { dedupeKey: `colour-in:${done.id}` } })).toBe(1);
    expect(await buildColourInEmail(done.id)).toBeNull(); // no address
    await db.printPage.update({ where: { id: page.id }, data: { email: "sam@example.com" } });
    const mail = (await buildColourInEmail(done.id))!;
    expect(mail).toMatchObject({ to: "sam@example.com", subject: "Dark Blue PLA is in the printer" });
    expect(mail.html).toContain(`/for/${page.slug}`);
  });

  it("takes typed ones, three at a time, once each, and they can be taken back", async () => {
    expect((await ask({ other: "  glow   in the <dark> " })).status).toBe(200);
    expect((await openColourRequests())[0]).toMatchObject({ name: "glow in the dark", hex: null });
    expect((await ask({ other: "Glow in the dark" })).status).toBe(400);
    expect((await ask({ other: " " })).status).toBe(400);
    expect((await ask({ colour: "PLA:nope" })).status).toBe(400);
    await ask({ colour: "PLA:orange" });
    await ask({ colour: "PLA:green" });
    expect((await ask({ colour: "PLA:peach" })).status).toBe(400);
    await ask({ takeBack: (await openColourRequests())[0].id });
    expect((await ask({ colour: "PLA:peach" })).status).toBe(200);
  });

  it("needs their login", async () => {
    expect((await ask({ colour: "PLA:orange" }, false)).status).toBe(401);
    expect(await openColourRequests()).toEqual([]);
  });
});

describe("a photo of what it is", () => {
  const photoOf = async (id: string) => {
    await vi.waitFor(async () => expect((await job(id)).photoKey).toBeTruthy());
    const bytes = await getStorage().get((await job(id)).photoKey!);
    const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x) * info.channels + 3)];
    return { info, corner: at(2, 2), middle: at(info.width >> 1, info.height >> 1) };
  };
  const solid = (r: number, g: number, b: number, width: number) => sharp({ create: { width, height: 300, channels: 3, background: { r, g, b } } }).png().toBuffer();
  const add = async (file: Parameters<typeof prepare>[1]) => {
    const r = await prepare(page, file, opts);
    if (!("jobId" in r)) throw new Error("no job");
    return photoOf(r.jobId);
  };

  it("is the listing's photo, shrunk; a broken one doesn't stop anything", async () => {
    const p = await add({ name: "dragon.stl", bytes: cube(20), photo: new Uint8Array(await solid(250, 10, 10, 1200)) });
    expect(p.info).toMatchObject({ format: "raw", width: 480 });
    expect(p.middle[0]).toBeGreaterThan(230);
    const q = await add({ name: "cat.stl", bytes: cube(20), photo: strToU8("<html>not a photo</html>") });
    expect(q.info.width).toBe(480); // drawn instead
  });

  it("is the one inside the 3MF, or the model drawn in the spool's colour", async () => {
    const z = { "Metadata/plate_1.png": new Uint8Array(await solid(10, 200, 10, 300)), "Metadata/plate_2.png": new Uint8Array(await solid(10, 10, 200, 300)) };
    expect(pictureIn(zipSync(z), 2)).toEqual(z["Metadata/plate_2.png"]);
    expect(pictureIn(cube(5))).toBeNull();
    const p = await add({ name: "dragon.stl", bytes: cube(20) });
    expect(p.corner[0]).toBeGreaterThan(225); // plain background
    expect(p.middle[2]).toBeGreaterThan(p.middle[1] + 20); // purple
  });

  it("is only for the admin", async () => {
    expect((await jobPhotoRoute.GET(new Request("http://x/api/admin/printing/photo?job=1"))).status).toBe(401);
  });
});

describe("several colours", () => {
  /** Three little pyramids in the file's filaments 1 (purple), 2 (white) and 4 (near black). */
  const file = () => {
    const part = (filament: number, x: number) => ({ item: 0, vertices: Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]), triangles: Uint32Array.from([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]), paint: Array(4).fill(null), transform: [1, 0, 0, 0, 1, 0, 0, 0, 1, x, 0, 0], filament, kind: "normal_part" });
    const z = unzipSync(recolour([part(1, 0), part(2, 20), part(4, 40)], (n) => n, 1, "trio"));
    z["Metadata/project_settings.config"] = strToU8(JSON.stringify({ filament_colour: ["#7B3FB8", "#FFFFFF", "#00FF00", "#101010"] }));
    return { name: "trio.3mf", bytes: zipSync(z) };
  };
  const purple = { slot: 1, color: PURPLE }, white = { slot: 2, color: "#FFFFFF" };
  const picked = { ...opts, colours: { "1": purple, "2": white, "4": purple } };

  it("asks which spool each colour gets, listing only the ones it uses", async () => {
    const r = await prepare(page, file(), opts);
    expect(r).toMatchObject({ choose: "colours" });
    if (!("choose" in r) || r.choose !== "colours") throw new Error();
    expect(r.options.map((o) => o.n).sort()).toEqual([1, 2, 4]);
    expect(r.options.find((o) => o.n === 2)).toMatchObject({ hex: "#FFFFFF", share: expect.closeTo(1 / 3, 2) });
    expect(fake.sliced).toEqual([]);
  });

  it("prints with those spools, and colours on the same spool count once", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T20:00:00Z") });
    const r = await prepare(page, file(), picked);
    if (!("jobId" in r)) throw new Error("no job");
    await vi.waitFor(async () => expect((await job(r.jobId)).status).toBe("PRINTING"));
    const { model, spools } = fake.sliced[0] as { model: Uint8Array; spools: unknown };
    expect(spools).toEqual([{ material: "PLA", color: PURPLE }, { material: "PLA", color: "#FFFFFF" }]);
    expect(parse3mf(model).parts.map((p) => p.filament)).toEqual([1, 2, 1]);
    expect(fake.started).toEqual([expect.objectContaining({ amsMapping: [1, 2] })]);
    expect((await pageStatus(page)).jobs[0].colors).toEqual([PURPLE, "#FFFFFF"]);
  });

  it("slices it as a normal print when it's all one colour", async () => {
    for (const colours of ["one" as const, { "1": white, "2": white, "4": white }]) {
      await prepare(page, file(), { ...opts, colours });
      await vi.waitFor(() => expect(fake.sliced.at(-1)).toMatchObject({ material: "PLA", fileName: "Sam: trio" }));
      await vi.waitFor(async () => expect(await db.machineJob.count({ where: { status: "PREPARING" } })).toBe(0));
    }
  });

  it("won't mix PLA and PETG, miss a colour, or use a spool that's gone", async () => {
    await expect(prepare(page, file(), { ...opts, colours: { "1": purple, "2": white, "4": { slot: 0, color: "#111111" } } })).rejects.toThrow(/don't stick/);
    await expect(prepare(page, file(), { ...opts, colours: { "1": purple, "2": white } })).rejects.toThrow(/every colour/);
    await expect(prepare(page, file(), { ...opts, colours: { "1": purple, "2": { slot: 2, color: "#FF0000" }, "4": white } })).rejects.toThrow(/just changed/);
  });

  it("checks the spools again if it's printed later", async () => {
    const j = await db.machineJob.create({ data: { printerId: "a1-mini", title: "Sam: trio", source: "page", pageId: page.id, status: "READY", fileKey: "x", amsMapping: "[1,2]", filaments: JSON.stringify([{ id: 1, type: "PLA", color: PURPLE, grams: 5 }, { id: 2, type: "PLA", color: "#EE0000", grams: 5 }]) } });
    expect((await pageStatus(page)).jobs[0].matched).toBe(true);
    await expect(printIt(page, j.id, 0, null)).rejects.toThrow(/changed since you picked/);
  });
});

describe("limits", () => {
  const done = (at: string, grams = 10, status = "DONE") => db.machineJob.create({ data: { printerId: "a1-mini", title: "Sam: x", source: "page", pageId: page.id, status, approvedAt: new Date(at), finishedAt: new Date(at), grams, filaments: JSON.stringify([{ id: 1, type: "PLA", color: "#FFFFFF", grams }]), spools: JSON.stringify([{ type: "PLA", color: PURPLE, name: "PLA" }]) } });
  const now = new Date("2026-12-29T20:00:00Z");

  it("counts by shop month, and failed prints give their turn back", async () => {
    await limits({ maxPerMonth: 2 });
    await done("2026-12-01T07:59:00Z"); // still November in Victoria
    await done("2026-12-01T08:01:00Z");
    await done("2026-12-10T20:00:00Z", 10, "FAILED");
    expect(await overLimit(page, undefined, now)).toBeNull();
    await done("2026-12-10T20:00:00Z");
    expect(await overLimit(page, undefined, now)).toMatch(/all 2 prints for December.*January 1/);
    expect(await overLimit(page, undefined, new Date("2027-01-01T08:01:00Z"))).toBeNull();
  });

  it("stops at the total, before anything is sliced", async () => {
    await limits({ maxPrints: 1 });
    await done("2026-03-01T20:00:00Z");
    await expect(prepare(page, { name: "a.stl", bytes: cube(20) }, opts)).rejects.toThrow(/used your one print/);
    expect(fake.sliced).toEqual([]);
  });

  it("two at once can't both take the last turn", async () => {
    const a = await make(), b = await make();
    await limits({ maxPrints: 1 });
    const r = await Promise.allSettled([printIt(page, a, 1, PURPLE), printIt(page, b, 1, PURPLE)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  });

  it("adds up filament for this page only", async () => {
    await done("2026-12-05T20:00:00Z", 30);
    await done("2026-11-15T20:00:00Z", 12);
    await db.machineJob.create({ data: { printerId: "a1-mini", title: "mine", source: "upload", status: "DONE", finishedAt: now, grams: 500 } });
    const u = await usage(page, now);
    expect(u).toMatchObject({ grams: 42, gramsThisMonth: 30, total: 2, thisMonth: 1, month: "December" });
    expect(u.months[0].rows).toEqual([expect.objectContaining({ color: PURPLE, grams: 30 })]);
  });
});

describe("the status page", () => {
  const job = (status: string, over = {}) => db.machineJob.create({ data: { printerId: "a1-mini", title: "Sam: dragon", source: "page", pageId: page.id, status, amsMapping: "[1]", ...over } });
  const see = async (token: string) => watchRoute.GET(new Request("https://x.test/"), { params: Promise.resolve({ token }) });
  const look = async (token: string, after = "") => (await photoRoute.GET(new Request(`https://x.test/?after=${after}`), { params: Promise.resolve({ token }) })).status;

  it("shows progress, when it's done and the camera, without a login", async () => {
    fake.idle = false;
    const token = auth.watchToken((await job("PRINTING")).id);
    expect(await (await see(token)).json()).toMatchObject({ title: "dragon", percent: 40, remainingMin: 30, camera: true, eta: expect.stringMatching(/[ap]m$/) });
    expect(await look(token)).toBe(200);
    expect(await look(token, "7")).toBe(204); // seen that one
  });

  it("keeps the camera shut unless this print is on the bed", async () => {
    for (const status of ["WAITING", "DONE", "FAILED"]) {
      const token = auth.watchToken((await job(status, status === "WAITING" ? {} : { finishedAt: new Date() })).id);
      expect((await (await see(token)).json()).camera, status).toBe(false);
      expect(await look(token), status).toBe(404);
    }
  });

  it("a made-up, old or switched-off link, or someone's order, shows nothing", async () => {
    const mine = await job("PRINTING"), other = await job("PRINTING");
    const order = await db.machineJob.create({ data: { printerId: "a1-mini", title: "CP-1", source: "order", status: "PRINTING" } });
    const old = await job("DONE", { finishedAt: new Date(Date.now() - 4 * 86_400_000) });
    const bad = [mine.id, `${mine.id}.nope`, `${other.id}.${auth.watchToken(mine.id).split(".")[1]}`, auth.watchToken(order.id), auth.watchToken(old.id)];
    for (const t of bad) expect([(await see(t)).status, await look(t)], t).toEqual([404, 404]);
    await db.printPage.update({ where: { id: page.id }, data: { active: false } });
    expect(await look(auth.watchToken(mine.id))).toBe(404);
  });

  it("emails the link once, only to the address you set", async () => {
    await db.outboxJob.deleteMany({ where: { template: "print-watch" } });
    const j = await job("PRINTING");
    await expect(emailWatch(page, j.id)).rejects.toThrow(/no email/);
    page = await db.printPage.update({ where: { id: page.id }, data: { email: "sam@example.com" } });
    expect(await emailWatch(page, j.id)).toBe("s•••@example.com");
    await emailWatch(page, j.id);
    expect(await db.outboxJob.count({ where: { template: "print-watch" } })).toBe(1);
    const mail = (await buildWatchEmail(j.id))!;
    expect(mail.to).toBe("sam@example.com");
    expect(mail.html).toContain(`/watch/${auth.watchToken(j.id)}`);
    const theirs = await db.machineJob.create({ data: { printerId: "a1-mini", title: "x", source: "page", pageId: "other", status: "PRINTING" } });
    await expect(emailWatch(page, theirs.id)).rejects.toThrow();
  });
});
