import { describe, expect, it } from "vitest";
import { uploadTimeoutMs } from "@/lib/bambu/printer";

describe("uploadTimeoutMs", () => {
  it("gives small files two minutes", () => expect(uploadTimeoutMs(1_000)).toBe(120_000));
  it("gives a 15 MB lamp well over the ~90 s the A1 Mini needs", () => expect(uploadTimeoutMs(15_052_008)).toBe(302_000));
});
