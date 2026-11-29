import { notFound } from "next/navigation";
import { printers } from "@config/printers";
import { EmailApprove } from "@/components/admin/printing/EmailApprove";
import { checkApprovalToken, type JobFilament } from "@/lib/bambu/jobs";
import { printerLive } from "@/lib/bambu/printer";
import { checkWindow, durationLabel, whenLabel } from "@/lib/bambu/window";
import { getEffectiveConfig } from "@/lib/config/effective";
import { db } from "@/lib/db";

export const metadata = { title: "Print this?", robots: { index: false } };
export const dynamic = "force-dynamic";

/** Opened from the "print this?" email: pick the spool, look at the plate, one press to print (or don't). */
export default async function PrintApprovePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; slot?: string; no?: string }> }) {
  const { id } = await params;
  const { t = "", slot, no } = await searchParams;
  if (!checkApprovalToken(id, t)) notFound();
  const job = await db.machineJob.findUnique({ where: { id } });
  if (!job) notFound();
  const item = job.orderItemId ? await db.orderItem.findUnique({ where: { id: job.orderItemId } }) : null;
  const cfg = await getEffectiveConfig();
  const hex = item ? (cfg.materials.find((m) => m.id === item.material)?.colors.find((c) => c.id === item.colorId)?.hex ?? "#888888") : null;
  const live = ["ASK", "WAITING"].includes(job.status) ? await printerLive(job.printerId, 4000) : null;
  const w = job.printSeconds ? checkWindow(job.printSeconds) : null;
  const timing = !job.printSeconds
    ? "The slicer didn't say how long it takes."
    : w?.ok
      ? `About ${durationLabel(job.printSeconds)}. Started now it ends around ${whenLabel(w.endsAt)}.`
      : w?.reason === "too-long"
        ? `About ${durationLabel(job.printSeconds)}: too long to finish in a day before the cutoff, so it can't run on its own.`
        : `About ${durationLabel(job.printSeconds)}. It can't finish tonight, so it starts ${w ? whenLabel(w.startAt) : "in the morning"}.`;

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <p className="text-xs font-semibold uppercase tracking-wider text-faint">{printers.find((p) => p.id === job.printerId)?.name}</p>
      <h1 className="font-display text-2xl font-bold">{job.title}</h1>
      <p className="mt-1 text-sm text-muted">{timing}</p>
      <div className="mt-6">
        <EmailApprove
          jobId={job.id}
          token={t}
          status={job.status}
          error={job.error}
          decline={no === "1"}
          filaments={JSON.parse(job.filaments) as JobFilament[]}
          want={item && hex ? { type: item.material, color: hex, name: `${item.colorName} ${item.material}` } : null}
          slots={live?.online ? live.slots : []}
          initialSlot={slot !== undefined && Number.isInteger(Number(slot)) ? Number(slot) : null}
        />
      </div>
    </main>
  );
}
