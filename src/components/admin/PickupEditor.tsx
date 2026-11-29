"use client";
import { useActionState, useRef, useState } from "react";
import { changePickupAction, type ActionState } from "@/app/admin/actions";
import { Button } from "@/components/ui/Button";
import { useFormFeedback } from "@/components/ui/useFormFeedback";
import { slotsFor } from "@/lib/pickup";
import type { PickupConfig } from "@config/pickup";

/**
 * "Change" under the pickup time on an order: any day, a usual slot or any other time,
 * and (ticked by default) an email telling the customer the new time.
 */
export function PickupEditor({ orderId, date, time, cfg }: { orderId: string; date: string | null; time: string | null; cfg: PickupConfig }) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(date ?? "");
  const [at, setAt] = useState(time ?? "");
  const [notify, setNotify] = useState(true);
  const [state, action, pending] = useActionState<ActionState, FormData>(async (prev, form) => {
    const r = await changePickupAction(prev, form);
    if (r.ok) setOpen(false);
    return r;
  }, {});
  const save = useRef<HTMLButtonElement>(null);
  useFormFeedback(state, save);
  const slots = day ? slotsFor(day, cfg) : [];

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-accent-text underline-offset-2 hover:underline">
        Change pickup
      </button>
    );
  }
  return (
    <form action={action} className="mt-2 space-y-3 rounded-2xl border border-line bg-surface p-4">
      <input type="hidden" name="orderId" value={orderId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs font-medium text-muted">
          Day
          <input type="date" name="date" value={day} onChange={(e) => setDay(e.target.value)} className="mt-1 block w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-fg" />
        </label>
        <label className="text-xs font-medium text-muted">
          Time
          <input type="time" name="time" step={900} value={at} onChange={(e) => setAt(e.target.value)} className="mt-1 block w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-fg" />
        </label>
      </div>
      {day && (
        <div className="flex flex-wrap gap-1.5">
          {slots.length ? (
            slots.map((s) => (
              <button key={s.time} type="button" onClick={() => setAt(s.time)} className={`rounded-full border px-2.5 py-1 text-xs ${at === s.time ? "border-accent bg-accent-soft font-semibold" : "border-line hover:border-accent-line"}`}>
                {s.label}
              </button>
            ))
          ) : (
            <span className="text-xs text-muted">Not a usual pickup day. Type any time, or leave it blank to arrange one.</span>
          )}
        </div>
      )}
      <label className="block text-xs font-medium text-muted">
        Note for the customer (optional)
        <textarea name="note" rows={2} className="mt-1 block w-full rounded-xl border border-line bg-bg px-3 py-2 text-sm text-fg" placeholder="Sorry for the shuffle, it's a busy week!" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="size-4" />
        <input type="hidden" name="notify" value={notify ? "on" : "off"} />
        Email the customer the new time
      </label>
      <div className="flex gap-2">
        <Button ref={save} type="submit" size="sm" disabled={pending || !day}>
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
