"use client";
import { useState, useTransition } from "react";
import { startOrderPrintAction } from "@/app/admin/print-actions";
import { Button } from "@/components/ui/Button";
import { toast } from "@/components/ui/Toast";

/** "Start 3D print": sends the order's prints to the printer as if it had just been bought. */
export function StartPrintButton({ orderId }: { orderId: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="space-y-1.5">
      <Button
        type="button"
        variant="secondary"
        className="w-full"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await startOrderPrintAction(orderId);
            const text = r.ok ? r.message : r.error;
            setNote(text);
            toast(text, r.ok ? "success" : "error");
          })
        }
      >
        {pending ? "Sending…" : "Start 3D print"}
      </Button>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}
