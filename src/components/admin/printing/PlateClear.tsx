"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { plateClearAction } from "@/app/admin/print-actions";
import { Button } from "@/components/ui/Button";

/** "The plate is clear": saved for whatever prints next, which then goes without asking the camera. */
export function PlateClear({ printerId, saved }: { printerId: string; saved: boolean }) {
  const router = useRouter();
  const [pressed, setPressed] = useState<{ on: boolean; was: boolean } | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  // What you just pressed, until the page catches up.
  const on = pressed && pressed.was === saved ? pressed.on : saved;
  const press = (clear: boolean) =>
    start(async () => {
      const r = await plateClearAction(printerId, clear);
      setNote(r.ok ? { ok: true, text: r.message } : { ok: false, text: r.error });
      if (r.ok) setPressed({ on: clear && r.saved, was: saved });
      router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      {on ? (
        <>
          <span className="rounded-full bg-success/15 px-4 py-2 font-semibold text-success">Plate is clear, ready for the next print</span>
          <button type="button" disabled={pending} onClick={() => press(false)} className="text-muted underline-offset-2 hover:text-fg hover:underline">
            It isn&apos;t any more
          </button>
        </>
      ) : (
        <Button disabled={pending} onClick={() => press(true)}>
          {pending ? "Saving…" : "The plate is clear"}
        </Button>
      )}
      {note && <span className={note.ok ? "text-muted" : "text-danger"}>{note.text}</span>}
    </div>
  );
}
