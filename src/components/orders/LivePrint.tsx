"use client";
import { useEffect, useState } from "react";
import { pickup } from "@config/pickup";
import { Card } from "@/components/ui/Card";
import type { PrintProgress } from "@/lib/bambu/progress";

/** "Printing now, 43%" on the customer's order page, refreshed every 20 seconds while the tab is open. */
export function LivePrint({ token, initial }: { token: string; initial: PrintProgress | null }) {
  const [p, setP] = useState(initial);
  useEffect(() => {
    let stop = false;
    const t = setInterval(async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(`/api/orders/${token}/progress`, { cache: "no-store" });
        if (r.ok && !stop) setP(((await r.json()) as { progress: PrintProgress | null }).progress);
      } catch {
        /* try again next time */
      }
    }, 20_000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [token]);
  if (!p) return null;
  return <PrintProgressCard p={p} />;
}

export function PrintProgressCard({ p }: { p: PrintProgress }) {
  const plates = p.total > 1 ? ` · ${p.done} of ${p.total} prints done` : "";
  let title: string;
  let line: string;
  if (p.printing) {
    title = p.printing.paused ? "Paused on the printer" : p.printing.percent > 0 ? `Printing now, ${p.printing.percent}%` : "Starting on the printer";
    line = p.printing.remainingMin > 0 ? `About ${timeLeft(p.printing.remainingMin)} to go${plates}.` : `It's warming up and checking the bed${plates}.`;
  } else if (p.done >= p.total) {
    title = "Printed!";
    line = "It's off the printer. Next it gets cleaned up and checked.";
  } else {
    title = "In the print queue";
    line = p.nextStart ? `It's set to start ${new Date(p.nextStart).toLocaleString("en-CA", { timeZone: pickup.timeZone, weekday: "long", hour: "numeric", minute: "2-digit" })}${plates}.` : `It starts as soon as the printer is free${plates}.`;
  }
  const percent = p.printing ? p.printing.percent : p.done >= p.total ? 100 : 0;
  return (
    <Card flat highlight className="p-6 sm:p-8" aria-live="polite">
      <div className="flex items-center gap-2">
        {p.printing && !p.printing.paused && <span className="size-2.5 animate-pulse rounded-full bg-success" aria-hidden />}
        <h2 className="font-display text-lg font-semibold">{title}</h2>
      </div>
      <p className="mt-1 text-sm text-muted">{line}</p>
      <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-elev" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} aria-label="Print progress">
        <div className="h-full rounded-full bg-accent transition-[width] duration-700" style={{ width: `${percent}%` }} />
      </div>
    </Card>
  );
}

function timeLeft(min: number) {
  const m = Math.max(1, Math.round(min));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${m} min`;
}
