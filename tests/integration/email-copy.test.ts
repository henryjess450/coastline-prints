import { afterAll, describe, expect, it } from "vitest";
import { ALL_EMAILS } from "@/lib/email/copy/catalog";
import { PREVIEWS } from "@/lib/email/copy/previews";
import { emailCopy, saveEmailCopy, withDraftCopy } from "@/lib/email/copy/server";
import { readyForPickupEmail } from "@/lib/email/copy/defs/orders";
import { db } from "@/lib/db";

afterAll(() => db.setting.deleteMany({ where: { key: "email-copy" } }));

describe("Admin > Emails", () => {
  it("lists every email once, each with a preview", () => {
    const keys = ALL_EMAILS.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(PREVIEWS[k], k).toBeTypeOf("function");
  });

  it("renders every email and version with no {placeholders} left over and no em dashes", async () => {
    for (const def of ALL_EMAILS) {
      for (const v of def.variants?.map((x) => x.id) ?? [undefined]) {
        const e = await PREVIEWS[def.key](v);
        expect(e.subject, `${def.key}/${v}`).not.toMatch(/\{\w+\}/);
        expect(e.text, `${def.key}/${v}`).not.toMatch(/\{[a-zA-Z]+\}/);
        for (const f of Object.values(def.fields)) expect(f.default, def.key).not.toContain("—");
      }
    }
  }, 60_000);

  it("uses saved wording, drops wording that matches the original, and previews drafts", async () => {
    await saveEmailCopy(readyForPickupEmail, { heading: "Come get it, {firstName}!", button: readyForPickupEmail.fields.button.default });
    const row = JSON.parse((await db.setting.findUnique({ where: { key: "email-copy" } }))!.value);
    expect(row["ready-for-pickup"]).toEqual({ heading: "Come get it, {firstName}!" });

    const copy = await emailCopy(readyForPickupEmail, { firstName: "Sam", orderNumber: "CP-1", pickupDays: 30 });
    expect(copy.heading).toBe("Come get it, Sam!");
    expect(copy.subject).toBe("Your order CP-1 is ready for pickup");

    const draft = await withDraftCopy("ready-for-pickup", { subject: "Draft {orderNumber}" }, () => PREVIEWS["ready-for-pickup"]("booked"));
    expect(draft.subject).toBe("Draft CP-2611-SAMP");

    const sent = await PREVIEWS["ready-for-pickup"]("booked");
    expect(sent.html).toContain("Come get it, Sam!");
  });
});
