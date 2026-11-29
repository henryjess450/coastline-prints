"use client";
import { useState, useTransition } from "react";
import { emailApproveAction, emailDeclineAction } from "@/app/admin/print-actions";
import { Button } from "@/components/ui/Button";
import { JobStarter, type Filament, type Slot } from "./JobStarter";

const DONE: Record<string, string> = {
  PRINTING: "It's printing.",
  STARTING: "It's starting.",
  DONE: "This one's already printed.",
  DECLINED: "You said not to print this one.",
  FAILED: "This print failed. Check Admin > Print now.",
  CANCELLED: "This print was stopped.",
  NEEDS_FILE: "This one needs a sliced file first. Upload it on Admin > Print now.",
  PREPARING: "Still slicing. Try again in a minute.",
};

export function EmailApprove(p: { jobId: string; token: string; status: string; error: string | null; decline: boolean; filaments: Filament[]; want: { type: string; color: string; name: string } | null; slots: Slot[]; initialSlot: number | null }) {
  const [declined, setDeclined] = useState(false);
  const [pending, start] = useTransition();
  if (declined) return <p className="text-lg">Okay, it won&apos;t print. It stays on the order for you to do later.</p>;
  if (!["ASK", "WAITING"].includes(p.status)) return <p className="text-lg">{DONE[p.status] ?? p.status}</p>;
  if (p.decline)
    return (
      <div className="space-y-3">
        <p>Don&apos;t print this one?</p>
        <Button variant="danger" disabled={pending} onClick={() => start(async () => setDeclined((await emailDeclineAction(p.jobId, p.token)).ok))}>
          Don&apos;t print
        </Button>
      </div>
    );
  return (
    <div className="space-y-4">
      {p.status === "WAITING" && <p className="text-sm text-warning">{p.error ?? "You already said yes. It's waiting for the printer or the morning."}</p>}
      <JobStarter
        filaments={p.filaments}
        want={p.want}
        slots={p.slots}
        initialSlot={p.initialSlot}
        cameraSrc={`/print/${p.jobId}/camera?t=${p.token}`}
        allowAnyTime={false}
        goLabel={p.status === "WAITING" ? "Start now" : "Print it"}
        onGo={(mapping, opts) => emailApproveAction(p.jobId, p.token, mapping, opts.plateConfirmed)}
      />
      {p.status === "ASK" && (
        <button type="button" className="text-sm text-muted underline-offset-2 hover:underline" disabled={pending} onClick={() => start(async () => setDeclined((await emailDeclineAction(p.jobId, p.token)).ok))}>
          Don&apos;t print
        </button>
      )}
    </div>
  );
}
