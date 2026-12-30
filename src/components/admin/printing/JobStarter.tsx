"use client";
import { useEffect, useState, useTransition } from "react";
import { Button } from "@/components/ui/Button";
import { pickup } from "@config/pickup";
import { shopTime } from "@/lib/bambu/window";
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
  saved,
  onPick,
  schedule = false,
  scheduledAt,
  onSchedule,
  cameraSrc,
  anyTimeUntil,
  anyTimeSaved = false,
  goLabel = "Go",
  onGo,
}: {
  filaments: Filament[];
  want: { type: string; color: string; name: string } | null;
  slots: Slot[];
  initialSlot?: number | null;
  /** The slots already saved on the job (one per filament); shown picked. */
  saved?: number[] | null;
  /** Waiting prints: save each pick straight away, so it starts with that spool by itself. */
  onPick?: (amsMapping: number[]) => Promise<Result>;
  /** Offer "start at a set time" on Go. */
  schedule?: boolean;
  /** Waiting prints: when it's set to start, and moving it. `at` is ISO, null for "as soon as it can". */
  scheduledAt?: string | null;
  onSchedule?: (at: string | null, anyTime: boolean) => Promise<Result>;
  cameraSrc: string | null;
  /** Offer "print it anyway", past this cutoff ("9:15 pm"). */
  anyTimeUntil?: string;
  /** Already ticked for this print. */
  anyTimeSaved?: boolean;
  goLabel?: string;
  onGo: (amsMapping: number[], opts: { anyTime: boolean; plateConfirmed: boolean; startAt?: string | null }) => Promise<Result>;
}) {
  const list = filaments.length ? filaments : [{ id: 1, type: want?.type ?? "PLA", color: want?.color ?? "#888888", grams: 0 }];
  const loaded = slots.filter((s) => !s.empty);
  const [map, setMap] = useState<Record<number, number | null>>(() =>
    Object.fromEntries(list.map((f, i) => [f.id, saved?.[f.id - 1] ?? (i === 0 && initialSlot != null ? initialSlot : nearestSlot(list.length === 1 && want ? want : f, loaded))])),
  );
  const [pickNote, setPickNote] = useState<Result | null>(null);
  const toMapping = (m: Record<number, number | null>) => Array.from({ length: Math.max(...list.map((f) => f.id)) }, (_, i) => m[i + 1] ?? m[list[0].id] ?? 0) as number[];
  const pick = (fid: number, slot: number) => {
    const next = { ...map, [fid]: slot };
    setMap(next);
    if (!onPick || !list.every((f) => next[f.id] != null)) return;
    setPickNote(null);
    start(async () => setPickNote(await onPick(toMapping(next))));
  };
  const [anyTime, setAnyTime] = useState(anyTimeSaved);
  const [when, setWhen] = useState<"asap" | "at">("asap");
  const [at, setAt] = useState(() => toLocalInput(scheduledAt ?? new Date(Date.now() + 3600_000).toISOString()));
  const [schedNote, setSchedNote] = useState<Result | null>(null);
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
                  onClick={() => pick(f.id, s.index)}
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
      {onPick && (
        <p className={cn("text-xs", pickNote && !pickNote.ok ? "text-danger" : "text-muted")}>
          {pickNote && !pickNote.ok ? pickNote.error : pickNote?.ok ? "Saved. It starts with this spool by itself." : ready ? "Tap a spool to change it. It saves right away and starts with that one by itself." : "Tap the spool to use. It saves right away and starts with that one by itself."}
        </p>
      )}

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

      {anyTimeUntil && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={anyTime} onChange={(e) => setAnyTime(e.target.checked)} className="mt-0.5 size-4" />
          <span>
            Print it anyway. <span className="text-muted">(I know it can run past {anyTimeUntil} or start before opening.)</span>
          </span>
        </label>
      )}

      {onSchedule ? (
        <div className="space-y-2 rounded-2xl border border-line p-3">
          <div className="text-sm">
            Starts <span className="font-semibold">{scheduledAt ? whenText(scheduledAt) : anyTimeSaved ? "as soon as the printer is free" : "as soon as the printer is free and the time allows"}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="h-9 rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-accent-line" />
            <Button size="sm" variant="secondary" disabled={pending || !at} onClick={() => start(async () => setSchedNote(await onSchedule(fromLocalInput(at), anyTime)))}>
              Start at this time
            </Button>
            {scheduledAt && (
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => setSchedNote(await onSchedule(null, anyTime)))}>
                As soon as it can
              </Button>
            )}
          </div>
          {schedNote && <p className={cn("text-xs", schedNote.ok ? "text-success" : "text-danger")}>{schedNote.ok ? schedNote.message : schedNote.error}</p>}
        </div>
      ) : (
        schedule && (
          <div className="space-y-2 text-sm">
            <div className="flex flex-wrap gap-1.5">
              {(["asap", "at"] as const).map((w) => (
                <button key={w} type="button" onClick={() => setWhen(w)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", when === w ? "border-accent bg-accent-soft" : "border-line bg-surface")}>
                  {w === "asap" ? "As soon as it can" : "At a set time"}
                </button>
              ))}
            </div>
            {when === "at" && <input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="h-9 rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-accent-line" />}
          </div>
        )
      )}

      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={plateOk} onChange={(e) => setPlateOk(e.target.checked)} className="mt-0.5 size-4" />
        <span>
          I&apos;ve looked: the plate is clear. <span className="text-muted">(Leave it unticked and the camera decides; it waits if it sees anything on the plate.)</span>
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="lg"
          disabled={pending || !ready}
          onClick={() =>
            start(async () => {
              setResult(await onGo(toMapping(map), { anyTime, plateConfirmed: plateOk, startAt: schedule && when === "at" && at ? fromLocalInput(at) : null }));
            })
          }
        >
          {pending ? "Sending…" : schedule && !onSchedule && when === "at" ? "Schedule it" : goLabel}
        </Button>
        {result && <span className={cn("text-sm", result.ok ? "text-success" : "text-danger")}>{result.ok ? result.message : result.error}</span>}
      </div>
    </div>
  );
}

/** ISO → the "YYYY-MM-DDTHH:mm" a datetime-local input wants, on the shop's clock (same on the server and in the browser). */
function toLocalInput(iso: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: pickup.timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The input's "YYYY-MM-DDTHH:mm" (shop time) → ISO. */
const fromLocalInput = (v: string) => shopTime(v.slice(0, 10), v.slice(11, 16)).toISOString();

const whenText = (iso: string) => new Date(iso).toLocaleString("en-CA", { timeZone: pickup.timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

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
