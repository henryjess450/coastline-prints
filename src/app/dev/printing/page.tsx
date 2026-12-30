import { notFound } from "next/navigation";
import { renderPrintProblemEmail, type ProblemKind } from "@/lib/bambu/approval-email";
import { printerPreviews } from "@/lib/email/copy/previews/printers";
import { checkWindow, shopTime, whenLabel } from "@/lib/bambu/window";
import { PrintingPreview, type Tab } from "./PrintingPreview";

export const metadata = { title: "Printing preview", robots: { index: false } };
export const dynamic = "force-dynamic";

const DETAIL: Record<ProblemKind, string> = {
  failed: "The printer stopped it (error 0300-4000).",
  error: "error 0700-2000 (it's paused).",
  stuck: "34 minutes",
  offline: "15 minutes",
};

/** DEV ONLY: each new Print now / order page piece with sample data (?tab=spools|schedule|ams|weekend|live|filament|alerts|plate). 404 in production. */
export default async function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const emails = await Promise.all(
    (Object.keys(DETAIL) as ProblemKind[]).map(async (kind) => {
      const e = await renderPrintProblemEmail({ title: "LL-2611-4V5M Village (Silver)", printerId: "a1-mini", kind, detail: DETAIL[kind], percent: 43 });
      return { kind, to: e.to, subject: e.subject, html: e.html };
    }),
  );
  for (const [kind, make] of [["finished", printerPreviews["print-finished"]], ["colour", printerPreviews["colour-in"]]] as const) {
    const e = await make(undefined);
    const html = (e.attachments ?? []).reduce((h, a) => h.replaceAll(`cid:${a.cid}`, `data:${a.contentType};base64,${a.content.toString("base64")}`), e.html);
    emails.unshift({ kind: kind as ProblemKind, to: e.to, subject: e.subject, html });
  }
  // Friday 7:30 pm, 2 h print: where does it go?
  const fri = checkWindow(2 * 3600, shopTime("2026-12-04", "19:30"));
  const sat = checkWindow(3600, shopTime("2026-12-05", "07:30"));
  const mon = checkWindow(3600, shopTime("2026-12-07", "07:30"));
  const weekend = [
    { when: "Friday 7:30 pm, 2 h print", result: fri.ok ? "Starts now" : "reason" in fri && fri.reason !== "too-long" ? `Waits until ${whenLabel(fri.startAt, shopTime("2026-12-04", "19:30"))}` : "Too long" },
    { when: "Saturday 7:30 am, 1 h print", result: sat.ok ? "Starts now" : "reason" in sat && sat.reason !== "too-long" ? `Waits until ${whenLabel(sat.startAt, shopTime("2026-12-05", "07:30"))}` : "Too long" },
    { when: "Monday 7:30 am, 1 h print", result: mon.ok ? "Starts now" : "Waits" },
  ];
  return <PrintingPreview tab={((await searchParams).tab ?? "spools") as Tab} emails={emails} weekend={weekend} />;
}
