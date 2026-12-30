import "server-only";
import { renderApprovalEmail, renderPlateBlockedEmail, renderPrintProblemEmail, type ProblemKind } from "@/lib/bambu/approval-email";
import { renderColourInEmail, renderWatchEmail } from "@/lib/pages/watch-email";
import type { EmailPreviews } from "./types";

const slots = [
  { index: 0, label: "Slot 1", type: "PLA", color: "#1F5FA8", name: "PLA Basic", remain: 80, empty: false },
  { index: 1, label: "Slot 2", type: "PLA", color: "#F28C28", name: "PLA Basic", remain: 45, empty: false },
  { index: 2, label: "Slot 3", type: "PETG", color: "#FFFFFF", name: "PETG HF", remain: 90, empty: false },
  { index: 3, label: "Slot 4", type: "", color: null, name: "Empty", remain: null, empty: true },
];

const PROBLEM: Record<ProblemKind, string> = {
  failed: "The printer stopped the print (error 0300-4000-0002-0001).",
  error: "Filament ran out or tangled (error 0700-2000-0002-0001).",
  stuck: "34 minutes",
  offline: "15 minutes",
};

export const printerPreviews: EmailPreviews = {
  "print-watch": () => renderWatchEmail({ to: "sam@example.com", name: "Sam", title: "Articulated Dragon", url: "https://example.com/watch/sample" }),
  "print-started": () => renderWatchEmail({ to: "sam@example.com", name: "Sam", title: "Articulated Dragon", url: "https://example.com/watch/sample", started: true }),
  "colour-in": () => renderColourInEmail({ to: "sam@example.com", name: "Sam", colour: "Dark Blue PLA", url: "https://example.com/for/sam" }),
  "print-problem": (v) => {
    const kind = (v && v in PROBLEM ? v : "failed") as ProblemKind;
    return renderPrintProblemEmail({ title: "CP-2611-SAMP dragon-planter.stl", printerId: "a1-mini", kind, detail: PROBLEM[kind], percent: 43 });
  },
  "plate-blocked": () => renderPlateBlockedEmail({ title: "CP-2611-SAMP dragon-planter.stl", printerId: "a1-mini", reason: "Something looks like it's on the plate (14% of it changed)." }),
  "print-approval": (v) => {
    // A 2 pm "now" for the start-now example; 8 pm for the one that waits for morning.
    const now = new Date(v === "tomorrow" ? "2026-12-04T04:00:00Z" : "2026-12-03T22:00:00Z");
    return renderApprovalEmail({
      jobId: "sample",
      title: "CP-2611-SAMP dragon-planter.stl",
      printerId: "a1-mini",
      status: v === "needs-file" ? "NEEDS_FILE" : "ASK",
      error: v === "needs-file" ? "No slicer is set up on the server, so slice this one yourself and upload it." : null,
      printSeconds: 3 * 3600 + 20 * 60,
      filaments: [{ id: 1, type: "PLA", color: "#1F5FA8", grams: 84 }],
      want: { type: "PLA", color: "#1E66B0", name: "Ocean Blue PLA" },
      slots,
      now,
    });
  },
};
