"use client";
import { useState } from "react";
import { Card } from "@/components/ui/Card";
import type { FilamentMonth } from "@/lib/bambu/filament-log";
import { cn } from "@/lib/cn";

/** Grams used per spool colour, by month, so you know what to reorder. */
export function FilamentUsed({ months }: { months: FilamentMonth[] }) {
  const [i, setI] = useState(0);
  const m = months[i];
  if (!m) return null;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-display text-lg font-bold">Filament used</h2>
        <div className="flex gap-1.5">
          {months.map((x, n) => (
            <button key={x.month} type="button" onClick={() => setI(n)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", n === i ? "border-accent bg-accent-soft" : "border-line bg-surface")}>
              {x.label.split(" ")[0]}
            </button>
          ))}
        </div>
      </div>
      <p className="text-sm text-muted">
        {m.total ? `${(m.total / 1000).toFixed(2)} kg in ${m.label}` : `Nothing used yet in ${m.label}`}. Updates while it prints. Counts prints sent from this site; ones started on the printer itself aren&apos;t in here.
      </p>
      {m.rows.length > 0 && (
        <ul className="mt-3 space-y-2">
          {m.rows.map((r) => (
            <li key={`${r.type}${r.color}`} className="flex items-center gap-3 text-sm">
              <span className="size-5 shrink-0 rounded-full border border-line" style={{ backgroundColor: r.color ?? "transparent" }} />
              <span className="min-w-0 flex-1">
                <span className="font-medium">{r.name}</span> <span className="text-muted">{r.type !== r.name ? r.type : ""}</span>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-elev">
                  <span className="block h-full bg-accent" style={{ width: `${Math.max(2, (r.grams / m.rows[0].grams) * 100)}%` }} />
                </span>
              </span>
              <span className="w-28 shrink-0 text-right font-mono text-xs">
                {r.grams} g · {r.prints} print{r.prints === 1 ? "" : "s"}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
