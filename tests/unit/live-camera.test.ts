import { EventEmitter } from "node:events";
import { afterEach, expect, it, vi } from "vitest";

const socks = vi.hoisted(() => [] as (NodeJS.EventEmitter & { destroy: () => void })[]);
vi.mock("node:tls", () => ({
  default: {
    connect: (_o: unknown, ready: () => void) => {
      const s = Object.assign(new EventEmitter(), { write: () => {}, setTimeout: () => {}, destroy: () => void s.emit("close") });
      socks.push(s);
      queueMicrotask(ready);
      return s;
    },
  },
}));
vi.mock("@/lib/bambu/printer", () => ({ bambuSettings: () => ({ host: "x", serial: "x", code: "x" }) }));
const { livePhoto } = await import("@/lib/bambu/live-camera");

const frame = (n: number) => {
  const jpg = Buffer.from([0xff, 0xd8, n]), head = Buffer.alloc(16);
  head.writeUInt32LE(jpg.length, 0);
  return Buffer.concat([head, jpg]);
};
afterEach(() => vi.useRealTimers());

it("shares one connection, reads photos split across packets, and hangs up when nobody's looking", () => {
  vi.useFakeTimers();
  expect(livePhoto("p")).toBeNull();
  expect(livePhoto("p")).toBeNull();
  expect(socks).toHaveLength(1);
  const two = Buffer.concat([frame(1), frame(2)]);
  socks[0].emit("data", two.subarray(0, 9));
  expect(livePhoto("p")).toBeNull();
  socks[0].emit("data", two.subarray(9));
  expect(livePhoto("p")?.jpg[2]).toBe(2);
  vi.advanceTimersByTime(13_000);
  expect(livePhoto("p")).toBeNull(); // closed, and the old photo isn't passed off as live
  expect(socks).toHaveLength(1);
  vi.advanceTimersByTime(3000);
  livePhoto("p");
  expect(socks).toHaveLength(2);
});
