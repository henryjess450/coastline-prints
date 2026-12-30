"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { controlAction, declineAction, goAction, moveAction, prepareNowAction, saveEmptyPlateAction, scheduleAction, setSlotsAction, savePlateAreaAction, setServiceAction } from "@/app/admin/print-actions";
import { answerColourAction } from "@/app/admin/page-actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import type { FilamentMonth } from "@/lib/bambu/filament-log";
import { AmsSlots, type Palette } from "./AmsEditor";
import { FilamentUsed } from "./FilamentUsed";
import { PlateClear } from "./PlateClear";
import { CameraImage, JobStarter, type Filament, type Slot } from "./JobStarter";

export type JobRow = {
  id: string;
  title: string;
  /** A picture of what it is. */
  photo: string | null;
  source: string;
  status: string;
  error: string | null;
  time: string | null;
  grams: number | null;
  filaments: Filament[];
  want: { type: string; color: string; name: string } | null;
  startAfter: string | null;
  /** When it should start and finish, going by the line. */
  soon: { starts: string; done: string } | null;
  /** You said it may run outside the time window. */
  anyTime: boolean;
  /** The AMS slot saved for each of the file's filaments (set once it's said yes). */
  amsMapping: number[] | null;
  at: string;
};

type Live = { configured: boolean; online: boolean; state: string; percent: number; remainingMin: number; job: string; slots: Slot[]; loaded: number | null; error: string | null; plateClear?: boolean; filament?: FilamentMonth[]; /** Colour requests still open. */ asked?: string[] };
type Area = { x: number; y: number; w: number; h: number };

const STATUS: Record<string, { label: string; tone: string }> = {
  PREPARING: { label: "Slicing", tone: "text-muted" },
  ASK: { label: "Waiting for your yes", tone: "text-warning" },
  READY: { label: "Ready", tone: "text-accent-text" },
  NEEDS_FILE: { label: "Needs a sliced file", tone: "text-warning" },
  WAITING: { label: "Waiting to start", tone: "text-accent-text" },
  STARTING: { label: "Starting", tone: "text-accent-text" },
  PRINTING: { label: "Printing", tone: "text-success" },
  DONE: { label: "Done", tone: "text-muted" },
  DECLINED: { label: "Not printed", tone: "text-faint" },
  FAILED: { label: "Failed", tone: "text-danger" },
  CANCELLED: { label: "Stopped", tone: "text-faint" },
};

const STATE_LABEL: Record<string, string> = { IDLE: "Idle", PREPARE: "Getting ready", RUNNING: "Printing", PAUSE: "Paused", FINISH: "Finished", FAILED: "Failed" };

export function PrintNowPanel(p: {
  printerId: string;
  printerName: string;
  connected: boolean;
  slicer: boolean;
  rules: { mustEndBy: string; earliestStart: string; weekendStart: string; auto: boolean };
  plate: { savedAt: string; area: Area; tolerance: number } | null;
  fleet: { id: string; name: string; out: { reason: string; backOn: string | null; since: string } | null }[];
  jobs: JobRow[];
  unprepared: { id: string; label: string }[];
  palette: Palette;
  filament: FilamentMonth[];
  /** Colours people with a print page asked for. */
  asked: { id: string; who: string; name: string; hex: string | null }[];
}) {
  const router = useRouter();
  const [live, setLive] = useState<Live | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const out = p.fleet.find((f) => f.id === p.printerId)?.out;
  const cam = `/api/admin/printing/camera?printer=${p.printerId}`;

  // Live status every 5 seconds; refresh the job list when the printer changes state.
  const lastState = useRef("");
  useEffect(() => {
    if (!p.connected) return;
    let stop = false;
    const poll = async () => {
      try {
        const r = await fetch(`/api/admin/printing/status?printer=${p.printerId}`, { cache: "no-store" });
        if (r.ok && !stop) {
          const l = (await r.json()) as Live;
          setLive(l);
          if (lastState.current && lastState.current !== l.state) router.refresh();
          lastState.current = l.state;
        }
      } catch {
        /* try again next time */
      }
    };
    void poll();
    const t = setInterval(poll, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [p.connected, p.printerId, router]);

  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, done?: string) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (done ? { ok: true, text: done } : null) : { ok: false, text: r.error ?? "That didn't work." });
      router.refresh();
    });

  const active = p.jobs.filter((j) => ["ASK", "READY", "NEEDS_FILE", "WAITING", "STARTING", "PRINTING", "PREPARING"].includes(j.status));
  const line = active.filter((j) => j.status === "WAITING");
  // Loading a colour someone asked for answers them by itself.
  const asked = p.asked.filter((a) => !live?.asked || live.asked.includes(a.id));
  const past = p.jobs.filter((j) => !active.includes(j));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Print now</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Send a print to the {p.printerName} with one press. Orders on it {p.rules.auto ? "get sliced and emailed to you to approve" : "wait for you here"}. Nothing starts before {fmt(p.rules.earliestStart)} on weekdays ({fmt(p.rules.weekendStart)} on weekends) or if it would still be running at {fmt(p.rules.mustEndBy)} (unless you tick Print it anyway), and nothing starts by itself unless the camera sees a clear plate or you press The plate is clear.
          </p>
        </div>
      </header>
      {msg && <p className={cn("text-sm", msg.ok ? "text-success" : "text-danger")}>{msg.text}</p>}

      {asked.length > 0 && (
        <Card className="p-5">
          <h2 className="font-display text-lg font-bold">Colours people asked for</h2>
          <p className="text-sm text-muted">These go away by themselves once the colour is set on a spool in the AMS.</p>
          <ul className="mt-2 divide-y divide-line">
            {asked.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                <span className="size-8 shrink-0 rounded-full border border-line bg-elev" style={a.hex ? { background: a.hex } : undefined} />
                <span className="min-w-32 flex-1 break-words">
                  <span className="block font-medium">{a.name}</span>
                  <span className="block text-sm text-muted">{a.who}</span>
                </span>
                <Button size="sm" disabled={pending} onClick={() => act(() => answerColourAction(a.id, true), "Done. It's off their page too.")}>
                  It&apos;s in the AMS
                </Button>
                <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => answerColourAction(a.id, false), `${a.who} will see that it's not this time.`)}>
                  Not this time
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Machines in and out of service */}
      <Card className="p-5">
        <h2 className="font-display text-lg font-bold">Machines</h2>
        <p className="text-sm text-muted">Out of service: customers see it greyed out and can&apos;t order prints on it, and nothing gets sent to it.</p>
        <ul className="mt-3 divide-y divide-line">
          {p.fleet.map((f) => (
            <ServiceRow key={f.id} printer={f} pending={pending} onSave={(o) => act(() => setServiceAction(f.id, o), o ? `${f.name} is out of service.` : `${f.name} is back in service.`)} />
          ))}
        </ul>
      </Card>

      {!p.connected ? (
        <Card className="p-5">
          <h2 className="font-display text-lg font-bold">Connect the {p.printerName}</h2>
          <p className="mt-1 text-sm text-muted">
            Add <code className="font-mono">BAMBU_A1_MINI_HOST</code>, <code className="font-mono">_SERIAL</code> and <code className="font-mono">_CODE</code> to .env and turn on LAN Only + Developer Mode on the printer. Steps in PRINTING.md.
          </p>
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* Live printer */}
          <Card className={cn("space-y-4 p-5", out && "opacity-70")}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="font-display text-lg font-bold">{p.printerName}</h2>
              <span className={cn("text-sm font-medium", live?.online ? "text-success" : "text-danger")}>{!live ? "Connecting…" : live.online ? (STATE_LABEL[live.state] ?? live.state) || "Online" : "Offline"}</span>
            </div>
            {live?.error && <p className="text-sm text-danger">{live.error}</p>}
            {live?.online && ["RUNNING", "PAUSE", "PREPARE"].includes(live.state) && (
              <div>
                <JobPhoto src={p.jobs.find((j) => j.status === "PRINTING")?.photo ?? null} className="mb-3 aspect-[4/3] w-full rounded-xl" />
                <div className="flex justify-between gap-3 text-sm">
                  <span className="truncate">{live.job}</span>
                  <span className="font-mono">
                    {live.percent}% · {timeLeft(live.remainingMin)} left
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-elev">
                  <div className="h-full bg-accent transition-[width]" style={{ width: `${live.percent}%` }} />
                </div>
                <div className="mt-3 flex gap-2">
                  {live.state === "PAUSE" ? (
                    <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => controlAction(p.printerId, "resume"))}>
                      Resume
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => controlAction(p.printerId, "pause"))}>
                      Pause
                    </Button>
                  )}
                  <Button size="sm" variant="danger" disabled={pending} onClick={() => confirm("Stop this print? It can't be resumed.") && act(() => controlAction(p.printerId, "stop"))}>
                    Stop
                  </Button>
                </div>
              </div>
            )}
            <PlateClear printerId={p.printerId} saved={!!live?.plateClear} />
            <AmsSlots printerId={p.printerId} slots={live?.slots ?? []} loaded={live?.loaded ?? null} palette={p.palette} online={!!live?.online} />
            <PlateTools printerId={p.printerId} cam={cam} plate={p.plate} pending={pending} act={act} />
          </Card>

          {/* Your own file */}
          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-bold">Print a file</h2>
            <p className="text-sm text-muted">Slice it in Bambu Studio or OrcaSlicer for the A1 Mini, export the plate as a .gcode.3mf, and drop it here. Then pick the filament and press Go.</p>
            <UploadBox printerId={p.printerId} onDone={() => router.refresh()} disabled={!!out} />
            {!p.slicer && <p className="text-xs text-faint">Order files aren&apos;t sliced automatically yet (no slicer set up on the server), so orders arrive as &quot;Needs a sliced file&quot;.</p>}
          </Card>
        </div>
      )}

      {p.unprepared.length > 0 && (
        <Card className="p-5">
          <h2 className="font-display text-lg font-bold">Orders on the {p.printerName}</h2>
          <p className="text-sm text-muted">Paid, not sent to the printer yet.</p>
          <ul className="mt-3 divide-y divide-line">
            {p.unprepared.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="truncate">{i.label}</span>
                <Button size="sm" variant="secondary" disabled={pending || !!out} onClick={() => act(() => prepareNowAction(i.id), "Getting it ready. It shows below.")}>
                  Get it ready
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-xl font-bold">Prints</h2>
        {active.length === 0 && <p className="text-sm text-muted">Nothing waiting.</p>}
        {line.length > 1 && <QueueOrder line={line} pending={pending} onMove={(id, to) => act(() => moveAction(id, to))} />}
        {active.map((j) => (
          <Card key={j.id} className="space-y-3 p-5">
            <JobHeader j={j} />
            {j.error && <p className={cn("text-sm", j.status === "WAITING" ? "text-warning" : "text-danger")}>{j.error}</p>}
            {j.status === "NEEDS_FILE" && <UploadBox printerId={p.printerId} jobId={j.id} onDone={() => router.refresh()} disabled={false} />}
            {["ASK", "READY", "WAITING"].includes(j.status) && (
              <JobStarter
                filaments={j.filaments}
                want={j.want}
                slots={live?.slots ?? []}
                saved={j.amsMapping}
                schedule
                onPick={j.status === "WAITING" ? (mapping) => setSlotsAction(j.id, mapping) : undefined}
                scheduledAt={j.status === "WAITING" ? j.startAfter : null}
                onSchedule={
                  j.status === "WAITING"
                    ? async (at, anyTime) => {
                        const r = await scheduleAction(j.id, at, anyTime);
                        router.refresh();
                        return r;
                      }
                    : undefined
                }
                cameraSrc={p.connected ? cam : null}
                anyTimeUntil={fmt(p.rules.mustEndBy)}
                anyTimeSaved={j.anyTime}
                goLabel={j.status === "WAITING" ? "Start now" : "Go"}
                onGo={async (mapping, opts) => {
                  const r = await goAction(j.id, mapping, opts);
                  router.refresh();
                  return r;
                }}
              />
            )}
            {["ASK", "READY", "NEEDS_FILE", "WAITING"].includes(j.status) && (
              <button type="button" disabled={pending} onClick={() => act(async () => (await declineAction(j.id), { ok: true }))} className="text-sm text-muted underline-offset-2 hover:text-fg hover:underline">
                {j.source === "upload" ? "Remove" : "Don't print"}
              </button>
            )}
          </Card>
        ))}
        {past.length > 0 && (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {past.map((j) => (
              <li key={j.id} className="px-4 py-2.5">
                <JobHeader j={j} small />
              </li>
            ))}
          </ul>
        )}
      </section>

      <FilamentUsed months={live?.filament ?? p.filament} />
    </div>
  );
}

/** The line, in the order it prints, with buttons to move things. */
export function QueueOrder({ line, pending, onMove }: { line: JobRow[]; pending: boolean; onMove: (id: string, to: "first" | "up" | "down") => void }) {
  return (
    <Card className="p-5">
      <h3 className="font-display text-lg font-bold">Up next</h3>
      <p className="text-sm text-muted">Prints go in this order. If one can&apos;t start yet (a set time, or too long for today), the next one that can goes instead.</p>
      <ol className="mt-2 divide-y divide-line">
        {line.map((j, i) => (
          <li key={j.id} className="flex flex-wrap items-center gap-3 py-3">
            <span className="w-5 shrink-0 text-center font-mono text-sm text-muted">{i + 1}</span>
            <JobPhoto src={j.photo} className="size-11 rounded-lg" />
            <span className="min-w-32 flex-1">
              <span className="block break-words font-medium">{j.title}</span>
              <span className="block text-xs text-muted">{[j.time && `about ${j.time}`, j.soon ? `starts around ${j.soon.starts}, done around ${j.soon.done}` : j.startAfter && `starts ${startLabel(j.startAfter)}`].filter(Boolean).join(" · ")}</span>
            </span>
            <span className="ml-auto flex gap-2">
              {i > 1 && (
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => onMove(j.id, "first")}>
                  Make first
                </Button>
              )}
              <Button size="sm" variant="secondary" disabled={pending || i === 0} aria-label={`Move ${j.title} up`} onClick={() => onMove(j.id, "up")}>
                ↑
              </Button>
              <Button size="sm" variant="secondary" disabled={pending || i === line.length - 1} aria-label={`Move ${j.title} down`} onClick={() => onMove(j.id, "down")}>
                ↓
              </Button>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

const startLabel = (iso: string) => new Date(iso).toLocaleString("en-CA", { timeZone: "America/Vancouver", weekday: "short", hour: "numeric", minute: "2-digit" });

/** 323 → "5 h 23 min", 45 → "45 min". */
function timeLeft(min: number) {
  const m = Math.max(0, Math.round(min));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${m} min`;
}

function JobHeader({ j, small }: { j: JobRow; small?: boolean }) {
  const s = STATUS[j.status] ?? { label: j.status, tone: "text-muted" };
  return (
    <div className="flex items-center gap-3">
      <JobPhoto src={j.photo} className={small ? "size-11 rounded-lg" : "size-20 rounded-xl"} />
      <div className="min-w-0 flex-1">
        <div className={cn("truncate font-medium", !small && "text-lg")}>{j.title}</div>
        <div className="text-xs text-muted">
          {j.source === "upload" ? "Your file" : j.source === "page" ? "Print page" : "Order"}
          {j.time && ` · about ${j.time}`}
          {j.grams ? ` · ${Math.round(j.grams)} g` : ""}
          {j.startAfter && j.status === "WAITING" && ` · starts ${startLabel(j.startAfter)}`}
        </div>
      </div>
      <span className={cn("shrink-0 text-sm font-medium", s.tone)}>{s.label}</span>
    </div>
  );
}

/** The listing's photo, or the model drawn. Nothing if there isn't one. */
export function JobPhoto({ src, className }: { src: string | null; className?: string }) {
  const [bad, setBad] = useState<string | null>(null);
  if (!src || bad === src) return null;
  // eslint-disable-next-line @next/next/no-img-element -- private, already small
  return <img src={src} alt="" loading="lazy" onError={() => setBad(src)} className={cn("shrink-0 border border-line bg-elev object-cover", className)} />;
}

function ServiceRow({ printer, pending, onSave }: { printer: { id: string; name: string; out: { reason: string; backOn: string | null } | null }; pending: boolean; onSave: (o: { reason: string; backOn: string | null } | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState(printer.out?.reason ?? "");
  const [backOn, setBackOn] = useState(printer.out?.backOn ?? "");
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="font-medium">{printer.name}</span>
          <span className={cn("ml-2 rounded-full px-2 py-0.5 text-xs font-medium", printer.out ? "bg-danger/15 text-danger" : "bg-success/15 text-success")}>{printer.out ? "Out of service" : "In service"}</span>
          {printer.out && (
            <div className="text-xs text-muted">
              {printer.out.reason || "No reason given"}
              {printer.out.backOn && ` · back around ${printer.out.backOn}`}
            </div>
          )}
        </div>
        {printer.out ? (
          <Button size="sm" variant="secondary" disabled={pending} onClick={() => onSave(null)}>
            Back in service
          </Button>
        ) : (
          !editing && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => setEditing(true)}>
              Take out of service
            </Button>
          )
        )}
      </div>
      {editing && !printer.out && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-48 flex-1 text-xs text-muted">
            Why (only you see this)
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Nozzle clogged" className="mt-1 h-9 w-full rounded-xl border border-line bg-surface px-3 text-sm text-fg outline-none focus:border-accent-line" />
          </label>
          <label className="w-40 text-xs text-muted">
            Back around (optional)
            <input value={backOn} onChange={(e) => setBackOn(e.target.value)} placeholder="Dec 5" className="mt-1 h-9 w-full rounded-xl border border-line bg-surface px-3 text-sm text-fg outline-none focus:border-accent-line" />
          </label>
          <Button
            size="sm"
            variant="danger"
            disabled={pending}
            onClick={() => {
              onSave({ reason, backOn: backOn || null });
              setEditing(false);
            }}
          >
            Take out
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      )}
    </li>
  );
}

function PlateTools({ printerId, cam, plate, pending, act }: { printerId: string; cam: string; plate: { savedAt: string; area: Area; tolerance: number } | null; pending: boolean; act: (fn: () => Promise<{ ok: boolean; error?: string }>, done?: string) => void }) {
  const [v, setV] = useState(0);
  const [area, setArea] = useState<Area>(plate?.area ?? { x: 0.2, y: 0.45, w: 0.6, h: 0.5 });
  const [tol, setTol] = useState(Math.round((plate?.tolerance ?? 0.03) * 100));
  const slider = (k: keyof Area, label: string) => (
    <label className="text-xs text-muted">
      {label}
      <input type="range" min={0} max={100} value={Math.round(area[k] * 100)} onChange={(e) => setArea((a) => ({ ...a, [k]: Number(e.target.value) / 100 }))} className="w-full" />
    </label>
  );
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs font-medium text-muted">
        <span>Plate camera</span>
        <button type="button" onClick={() => setV(Date.now())} className="underline-offset-2 hover:text-fg hover:underline">
          Refresh
        </button>
      </div>
      <div className="relative overflow-hidden rounded-2xl border border-line bg-elev">
        <CameraImage key={v} src={`${cam}&v=${v}`} className="aspect-video w-full object-cover" />
        {/* The part the clear-plate check looks at */}
        <div className="pointer-events-none absolute border-2 border-dashed border-accent" style={{ left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.w * 100}%`, height: `${area.h * 100}%` }} />
      </div>
      <p className="text-xs text-muted">
        {plate ? `Empty-plate photo saved ${new Date(plate.savedAt).toLocaleString("en-CA", { dateStyle: "medium", timeStyle: "short" })}.` : "No empty-plate photo yet, so nothing can start by itself."} Clear the plate, then save a photo of it empty. The dashed box is the part that gets checked.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => act(() => saveEmptyPlateAction(printerId), "Saved. That's what an empty plate looks like now.")}>
          This is the empty plate
        </Button>
      </div>
      {plate && (
        <details className="text-sm">
          <summary className="cursor-pointer text-muted">Adjust the checked area</summary>
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1">
            {slider("x", "Left")}
            {slider("y", "Top")}
            {slider("w", "Width")}
            {slider("h", "Height")}
            <label className="col-span-2 text-xs text-muted">
              Allowed change: {tol}% (raise it if a clear plate gets flagged, lower it if small prints slip through)
              <input type="range" min={1} max={20} value={tol} onChange={(e) => setTol(Number(e.target.value))} className="w-full" />
            </label>
          </div>
          <Button size="sm" className="mt-2" disabled={pending} onClick={() => act(() => savePlateAreaAction(printerId, area, tol / 100), "Saved.")}>
            Save area
          </Button>
        </details>
      )}
    </div>
  );
}

function UploadBox({ printerId, jobId, onDone, disabled }: { printerId: string; jobId?: string; onDone: () => void; disabled: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  async function send(file: File) {
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    const r = await fetch(`/api/admin/printing/upload?printer=${printerId}${jobId ? `&job=${jobId}` : ""}`, { method: "POST", body: form }).catch(() => null);
    setBusy(false);
    if (!r?.ok) setError(((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? "Upload failed.");
    else onDone();
  }
  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files[0];
        if (f && !disabled) void send(f);
      }}
      className={cn("block cursor-pointer rounded-2xl border-2 border-dashed px-4 py-6 text-center text-sm transition-colors", over ? "border-accent bg-accent-soft" : "border-line", disabled && "pointer-events-none opacity-50")}
    >
      <input type="file" accept=".3mf" className="sr-only" disabled={disabled || busy} onChange={(e) => e.target.files?.[0] && void send(e.target.files[0])} />
      {busy ? "Uploading…" : disabled ? "Out of service" : jobId ? "Drop the sliced .gcode.3mf for this order" : "Drop a .gcode.3mf here, or tap to choose"}
      {error && <span className="mt-2 block text-danger">{error}</span>}
    </label>
  );
}

const fmt = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
};
