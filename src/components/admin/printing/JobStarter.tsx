"use client";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

export type Slot = { index: number; label: string; type: string; color: string | null; name: string; remain: number | null; empty: boolean };
export type Filament = { id: number; type: string; color: string; grams: number };
type Result = { ok: boolean; message?: string; error?: string };

/** Nearest loaded spool to a colour (same material first). */
export function nearestSlot(want: { type: string; color: string } | null, slots: Slot[]) {
  if (!want) return null;
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) || 0);
  const a = rgb(want.color);
  const score = (s: Slot) => (s.type.toUpperCase().startsWith(want.type.toUpperCase().slice(0, 3)) ? 0 : 1e6) + rgb(s.color ?? "#000000").reduce((d, v, i) => d + (v - a[i]) ** 2, 0);
  return slots.filter((s) => !s.empty && s.color).sort((x, y) => score(x) - score(y))[0]?.index ?? null;
}

/**
 * Pick an AMS spool for each filament in the file, look at the plate, press Go.
 * The camera picture is there so you can see the plate is clear yourself.
 */
export function JobStarter({
  filaments,
  want,
  slots,
  initialSlot,
  cameraSrc,
  allowAnyTime,
  goLabel = "Go",
  onGo,
}: {
  filaments: Filament[];
  want: { type: string; color: string; name: string } | null;
  slots: Slot[];
  initialSlot?: number | null;
  cameraSrc: string | null;
  /** Your own uploads may run past the cutoff if you tick it. */
  allowAnyTime: boolean;
  goLabel?: string;
  onGo: (amsMapping: number[], opts: { anyTime: boolean; plateConfirmed: boolean }) => Promise<Result>;
}) {
  const list = filaments.length ? filaments : [{ id: 1, type: want?.type ?? "PLA", color: want?.color ?? "#888888", grams: 0 }];
  const loaded = slots.filter((s) => !s.empty);
  const [map, setMap] = useState<Record<number, number | null>>(() =>
    Object.fromEntries(list.map((f, i) => [f.id, i === 0 && initialSlot != null ? initialSlot : nearestSlot(list.length === 1 && want ? want : f, loaded)])),
  );
  const [anyTime, setAnyTime] = useState(false);
  const [plateOk, setPlateOk] = useState(false);
  const [cam, setCam] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const ready = list.every((f) => map[f.id] != null);

  return (
    <div className="space-y-4">
      {list.map((f) => (
        <div key={f.id}>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-medium text-muted">
            {list.length > 1 && <span className="inline-block size-3 rounded-full border border-line" style={{ backgroundColor: f.color }} />}
            {list.length > 1 ? `Colour ${f.id} (${f.type})` : want ? `They ordered ${want.name}` : "Filament"}
          </div>
          {loaded.length === 0 ? (
            <p className="text-sm text-muted">Can&apos;t see the AMS (printer offline?). It&apos;ll show here once the printer answers.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {loaded.map((s) => (
                <button
                  key={s.index}
                  type="button"
                  onClick={() => setMap((m) => ({ ...m, [f.id]: s.index }))}
                  className={cn("flex items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left transition-colors", map[f.id] === s.index ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-accent-line")}
                >
                  <span className="size-6 shrink-0 rounded-full border border-line" style={{ backgroundColor: s.color ?? "#ccc" }} />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{s.label}</span>
                    <span className="block truncate text-xs text-muted">
                      {s.name}
                      {s.remain != null && ` · ${s.remain}% left`}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      ))}

      {cameraSrc && (
        <div>
          <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-muted">
            <span>Build plate right now</span>
            <button type="button" onClick={() => setCam(Date.now())} className="underline-offset-2 hover:text-fg hover:underline">
              Refresh
            </button>
          </div>
          <CameraImage src={`${cameraSrc}${cameraSrc.includes("?") ? "&" : "?"}v=${cam}`} key={cam} className="aspect-video w-full rounded-2xl border border-line bg-elev object-cover" />
        </div>
      )}

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={plateOk} onChange={(e) => setPlateOk(e.target.checked)} className="mt-0.5 size-4" />
        <span>
          I&apos;ve looked: the plate is clear. <span className="text-muted">(Leave it unticked and the camera decides; it waits if it sees anything on the plate.)</span>
        </span>
      </label>
      {allowAnyTime && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={anyTime} onChange={(e) => setAnyTime(e.target.checked)} className="mt-0.5 size-4" />
          <span>Start now even if it runs past the evening cutoff</span>
        </label>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="lg"
          disabled={pending || !ready}
          onClick={() =>
            start(async () => {
              const mapping = Array.from({ length: Math.max(...list.map((f) => f.id)) }, (_, i) => map[i + 1] ?? map[list[0].id] ?? 0) as number[];
              setResult(await onGo(mapping, { anyTime, plateConfirmed: plateOk }));
            })
          }
        >
          {pending ? "Sending…" : goLabel}
        </Button>
        {result && <span className={cn("text-sm", result.ok ? "text-success" : "text-danger")}>{result.ok ? result.message : result.error}</span>}
      </div>
    </div>
  );
}

/**
 * The printer's camera picture, or a note when it can't be reached.
 * Fetches a new frame every 5 seconds (while the tab is visible) and only swaps it in once it has loaded, so it doesn't flash.
 */
export function CameraImage({ src, className, everyMs = 5_000 }: { src: string; className?: string; everyMs?: number }) {
  // The latest frame that finished loading, and which camera it came from.
  const [frame, setFrame] = useState({ src, url: src });
  const shown = frame.src === src ? frame.url : src;
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stop = false;
    const t = setInterval(() => {
      if (document.hidden) return;
      const next = `${src}${src.includes("?") ? "&" : "?"}t=${Date.now()}`;
      const img = new Image();
      img.onload = () => {
        if (stop) return;
        setFrame({ src, url: next });
        setFailed(false);
      };
      img.src = next;
    }, everyMs);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [src, everyMs]);
  if (failed) return <div className={cn(className, "flex items-center justify-center p-4 text-center text-sm text-muted")}>Can&apos;t reach the camera right now.</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={shown} alt="The printer's camera" onError={() => setFailed(true)} className={className} />;
}
