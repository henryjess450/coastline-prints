"use client";
import { useState, useTransition } from "react";
import { setAmsSlotAction } from "@/app/admin/print-actions";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { Slot } from "./JobStarter";

export type Palette = { type: string; colors: { name: string; hex: string }[] }[];

/**
 * The AMS slots. Tap one to say what's loaded in it (material + colour); it's
 * sent to the printer, same as editing the slot on the printer's screen.
 */
export function AmsSlots({ printerId, slots, loaded, palette, online }: { printerId: string; slots: Slot[]; loaded: number | null; palette: Palette; online: boolean }) {
  const [open, setOpen] = useState<number | null>(null);
  const slot = slots.find((s) => s.index === open) ?? null;
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-xs font-medium text-muted">
        <span>AMS</span>
        {online && slots.length > 0 && <span className="font-normal">Tap a slot to change what&apos;s in it</span>}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {slots.map((s) => (
          <button
            key={s.index}
            type="button"
            disabled={!online}
            onClick={() => setOpen(open === s.index ? null : s.index)}
            className={cn("rounded-xl border px-2.5 py-2 text-left text-xs transition-colors", open === s.index ? "border-accent bg-accent-soft" : loaded === s.index ? "border-accent" : "border-line hover:border-accent-line")}
          >
            <span className="mb-1 block size-4 rounded-full border border-line" style={{ backgroundColor: s.color ?? "transparent" }} />
            <span className="block font-semibold">{s.label}</span>
            <span className="block truncate text-muted">{s.empty ? "Empty" : s.name}</span>
          </button>
        ))}
        {online && !slots.length && <p className="col-span-full text-sm text-muted">No AMS reported yet.</p>}
      </div>
      {slot && <SlotEditor key={slot.index} printerId={printerId} slot={slot} palette={palette} onDone={() => setOpen(null)} />}
    </div>
  );
}

function SlotEditor({ printerId, slot, palette, onDone }: { printerId: string; slot: Slot; palette: Palette; onDone: () => void }) {
  const startType = palette.find((p) => slot.type && slot.type.toUpperCase() === p.type.toUpperCase())?.type ?? palette[0]?.type ?? "PLA";
  const [type, setType] = useState(startType);
  const [color, setColor] = useState(slot.color ?? "#FFFFFF");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const swatches = palette.find((p) => p.type === type)?.colors ?? [];
  const named = swatches.find((c) => c.hex.toLowerCase() === color.toLowerCase())?.name;

  return (
    <div className="mt-3 space-y-3 rounded-2xl border border-line bg-elev p-3">
      <div className="text-sm font-semibold">What&apos;s in {slot.label.toLowerCase()}?</div>
      <div className="flex flex-wrap gap-1.5">
        {palette.map((p) => (
          <button key={p.type} type="button" onClick={() => setType(p.type)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", type === p.type ? "border-accent bg-accent-soft" : "border-line bg-surface")}>
            {p.type}
          </button>
        ))}
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {swatches.map((c) => (
            <button
              key={c.hex + c.name}
              type="button"
              title={c.name}
              aria-label={c.name}
              onClick={() => setColor(c.hex)}
              className={cn("size-8 rounded-full border-2", color.toLowerCase() === c.hex.toLowerCase() ? "border-accent" : "border-line")}
              style={{ backgroundColor: c.hex }}
            />
          ))}
        </div>
      )}
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-line bg-surface" />
        {named ?? "Any other colour"} <span className="font-mono">{color.toUpperCase()}</span>
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await setAmsSlotAction(printerId, slot.index, type, color);
              setMsg(r.ok ? { ok: true, text: "Sent to the printer. It updates here in a few seconds." } : { ok: false, text: r.error ?? "That didn't work." });
              if (r.ok) setTimeout(onDone, 2500);
            })
          }
        >
          {pending ? "Sending…" : "Save"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        {msg && <span className={cn("text-xs", msg.ok ? "text-success" : "text-danger")}>{msg.text}</span>}
      </div>
    </div>
  );
}
