/** The A1 Mini screen: the badge replaces the plate picture; the G-code is untouched. */
import { describe, expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { writeFileSync } from "node:fs";

const { brandPrintFile, renderBadge, screenName, screenTitle } = await import("@/lib/bambu/screen");

const PNG = [0x89, 0x50, 0x4e, 0x47];

describe("printer screen badge", () => {
  it("shortens names for the screen", () => {
    expect(screenName("Sam Rivers")).toBe("Sam R.");
    expect(screenName("Cher")).toBe("Cher");
    expect(screenName("  mary  ann  smith ")).toBe("mary S.");
    expect(screenTitle("CP-2611-K4QD", "Sam Rivers")).toBe("CP-2611-K4QD · Sam R.");
  });

  it("swaps the plate pictures and keeps everything else", async () => {
    const file = zipSync({
      "Metadata/plate_1.gcode": strToU8("G28\nG1 X10"),
      "Metadata/plate_1.png": strToU8("old"),
      "Metadata/plate_1_small.png": strToU8("old"),
      "Metadata/plate_2.png": strToU8("other plate"),
      "Metadata/slice_info.config": strToU8("<config/>"),
    });
    const out = unzipSync(await brandPrintFile(file, 1, { orderNumber: "CP-2611-K4QD", name: "Sam Rivers" }));
    expect([...out["Metadata/plate_1.png"].slice(0, 4)]).toEqual(PNG);
    expect([...out["Metadata/plate_1_small.png"].slice(0, 4)]).toEqual(PNG);
    expect(new TextDecoder().decode(out["Metadata/plate_1.gcode"])).toBe("G28\nG1 X10");
    expect(new TextDecoder().decode(out["Metadata/plate_2.png"])).toBe("other plate");
  });

  it.runIf(process.env.SCREEN_PREVIEW_DIR)("writes previews", async () => {
    const dir = process.env.SCREEN_PREVIEW_DIR!;
    writeFileSync(`${dir}/coastline.png`, await renderBadge({ orderNumber: "CP-2611-K4QD", name: "Sam Rivers" }));
    writeFileSync(`${dir}/lightlab.png`, await renderBadge({ orderNumber: "LL-2611-M7PX", name: "Jordan Lee", brand: "lightlab" }));
    writeFileSync(`${dir}/page.png`, await renderBadge({ orderNumber: "VANTA Balisong Butterfly Knife Trainer", name: "Luca Arduini" }));
    writeFileSync(`${dir}/page-small.png`, await renderBadge({ orderNumber: "Sealed Envelope", name: "Luca Arduini", size: 128 }));
  });
});
