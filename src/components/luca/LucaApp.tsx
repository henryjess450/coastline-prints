"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { LucaStatus } from "@/lib/luca/prints";
import s from "./luca.module.css";

type Slot = LucaStatus["slots"][number];
type Job = LucaStatus["jobs"][number];
type Reply = { error?: string; jobId?: string; choose?: "file" | "plate"; options?: (string | number)[] };

async function send(url: string, init: RequestInit): Promise<Reply> {
  try {
    const r = await fetch(url, init);
    const body = (await r.json().catch(() => ({}))) as Reply;
    if (r.status === 401 && !url.endsWith("/login")) location.reload();
    return r.ok ? body : { error: body.error ?? "That didn't work. Try again." };
  } catch {
    return { error: "No connection. Try again." };
  }
}
const post = (url: string, body: unknown) => send(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

export function LucaApp({ loggedIn }: { loggedIn: boolean }) {
  return <div className={s.shell}>{loggedIn ? <Printer /> : <Login />}</div>;
}

function Login() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={s.login}
      onSubmit={async (e) => {
        e.preventDefault();
        const password = String(new FormData(e.currentTarget).get("password") ?? "");
        setBusy(true);
        const r = await post("/api/luca/login", { password });
        setBusy(false);
        if (r.error) setError(r.error);
        else router.refresh();
      }}
    >
      <h1>Hi Luca</h1>
      <label>
        <span className={s.status}>Password</span>
        <input className={s.input} name="password" type="password" autoComplete="current-password" required autoFocus style={{ marginTop: 8 }} />
      </label>
      <button className={s.go} disabled={busy}>
        {busy ? "Checking…" : "Come in"}
      </button>
      {error && (
        <p role="alert" className={s.err} style={{ marginTop: 0 }}>
          {error}
        </p>
      )}
    </form>
  );
}

/** A filament spool seen from the side of the reel, wound with its colour. */
function Spool({ color }: { color: string | null }) {
  return (
    <svg viewBox="0 0 84 84" aria-hidden>
      <circle cx="42" cy="42" r="40" fill="#2a2333" stroke="#4b3f5c" strokeWidth="1.5" />
      {color && <circle cx="42" cy="42" r="26" fill="none" stroke={color} strokeWidth="20" />}
      {color && [20, 25, 30].map((r) => <circle key={r} cx="42" cy="42" r={r} fill="none" stroke="#000" strokeOpacity="0.14" strokeWidth="1" />)}
      <circle cx="42" cy="42" r="15" fill="#09060d" stroke="#4b3f5c" strokeWidth="1.5" />
    </svg>
  );
}

function Printer() {
  const [st, setSt] = useState<LucaStatus | null>(null);
  const [lost, setLost] = useState(false);
  const [slot, setSlot] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/luca/status", { cache: "no-store" });
      if (r.status === 401) return location.reload();
      if (!r.ok) throw new Error();
      setSt((await r.json()) as LucaStatus);
      setLost(false);
    } catch {
      setLost(true);
    }
  }, []);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(() => document.hidden || void load(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  const picked = st?.slots.find((x) => x.index === slot && x.usable) ?? null;
  const line = lost
    ? "Lost the connection, trying again…"
    : !st
      ? "Checking the printer…"
      : { offline: "The printer is off right now.", out: "The printer is out of service right now.", free: "The printer is free.", busy: `The printer is busy${st.remainingMin ? ` for about ${mins(st.remainingMin)}` : ""}. You can still line one up.` }[st.printer];

  return (
    <div className={s.wrap}>
      <div className={s.top}>
        <h1>Hi Luca</h1>
        <button className={s.quiet} onClick={async () => (await send("/api/luca/login", { method: "DELETE" }), location.reload())}>
          Log out
        </button>
      </div>
      <p className={s.status} role="status">
        {line}
      </p>

      {!!st?.slots.length && (
        <>
          <h2 id="colours">Pick a colour</h2>
          <div className={s.spools} role="radiogroup" aria-labelledby="colours">
            {st.slots.map((x) => (
              <button key={x.index} type="button" role="radio" aria-checked={picked?.index === x.index} disabled={!x.usable} className={s.spool} onClick={() => setSlot(x.index)}>
                <Spool color={x.color} />
                <b>{x.name}</b>
                <small>{x.empty ? x.label : [x.type, x.remain === null ? null : `${x.remain}% left`, x.usable ? null : "can't print this here"].filter(Boolean).join(" · ")}</small>
              </button>
            ))}
          </div>
          <NewPrint slot={picked} onAdded={load} />
        </>
      )}

      {!!st?.jobs.length && (
        <>
          <h2>Your prints</h2>
          <div className={s.jobs}>
            {st.jobs.map((j) => (
              <JobCard key={j.id} job={j} slot={picked} onChange={load} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function NewPrint({ slot, onAdded }: { slot: Slot | null; onAdded: () => Promise<void> }) {
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [scale, setScale] = useState("100");
  const [supports, setSupports] = useState("auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<{ kind: "file" | "plate"; options: (string | number)[]; pick?: string } | null>(null);
  const [over, setOver] = useState(false);

  const choose = (f: File | null | undefined) => {
    if (!f) return;
    setFile(f);
    setLink("");
    setAsk(null);
    setError("");
  };

  const add = async (extra: { pick?: string; plate?: string } = {}) => {
    if (!slot) return;
    const form = new FormData();
    if (file) form.set("file", file);
    else form.set("link", link);
    form.set("slot", String(slot.index));
    form.set("scale", scale);
    form.set("supports", supports);
    for (const [k, v] of Object.entries(extra)) if (v) form.set(k, v);
    setBusy(true);
    setError("");
    const r = await send("/api/luca/model", { method: "POST", body: form });
    setBusy(false);
    if (r.error) return setError(r.error);
    if (r.choose) return setAsk({ kind: r.choose, options: r.options ?? [], pick: extra.pick });
    setAsk(null);
    setLink("");
    setFile(null);
    await onAdded();
  };

  return (
    <>
      <h2>What do you want to print?</h2>
      <form
        className={s.card}
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input
          className={s.input}
          aria-label="Link to the model"
          placeholder="Paste a link, like from MakerWorld"
          inputMode="url"
          autoCapitalize="off"
          autoCorrect="off"
          value={link}
          onChange={(e) => {
            setLink(e.target.value);
            setFile(null);
            setAsk(null);
          }}
        />
        <label
          className={`${s.drop} ${over ? s.over : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            choose(e.dataTransfer.files[0]);
          }}
        >
          <input
            type="file"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          {file ? file.name : "or add a file (STL, 3MF or zip)"}
        </label>
        <div className={s.opts}>
          <label>
            Size (%)
            <input className={s.input} type="number" inputMode="numeric" min={5} max={1000} required value={scale} onChange={(e) => setScale(e.target.value)} />
          </label>
          <label>
            Supports
            <select className={s.input} value={supports} onChange={(e) => setSupports(e.target.value)}>
              <option value="auto">Same as the designer</option>
              <option value="on">Yes, hold up overhangs</option>
              <option value="off">No</option>
            </select>
          </label>
        </div>
        <button className={`${s.go} ${s.wide}`} disabled={busy || !slot || (!file && !link.trim())}>
          {busy ? "Getting the model…" : slot ? "Get it ready" : "Pick a colour first"}
        </button>
        {error && (
          <p role="alert" className={s.err}>
            {error}
          </p>
        )}
        {ask && (
          <div style={{ marginTop: 16 }} role="group" aria-label="Choose one">
            <p>{ask.kind === "file" ? "There are a few models in there. Which one?" : "This one has a few plates. Which one?"}</p>
            <div className={s.picks}>
              {ask.options.map((o) => (
                <button key={o} type="button" className={s.pick} disabled={busy} onClick={() => add(ask.kind === "file" ? { pick: String(o) } : { pick: ask.pick, plate: String(o) })}>
                  {ask.kind === "file" ? String(o).split("/").pop() : `Plate ${o}`}
                </button>
              ))}
            </div>
          </div>
        )}
      </form>
    </>
  );
}

function JobCard({ job, slot, onChange }: { job: Job; slot: Slot | null; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = async (url: string, body: unknown) => {
    setBusy(true);
    const r = await post(url, body);
    setError(r.error ?? "");
    await onChange();
    setBusy(false);
  };
  const facts = [job.time && `about ${job.time}`, job.grams && `${job.grams} g`].filter(Boolean).join(", ");
  return (
    <div className={`${s.card} ${s.job}`}>
      <b>{job.title}</b>
      <p>
        {job.color && <span className={s.dot} style={{ background: job.color, display: "inline-block", verticalAlign: "-4px", marginRight: 7, borderColor: "#57436f" }} />}
        {job.text}
        {job.percent !== null && ` ${job.percent}%`}
        {job.remainingMin ? `, ${mins(job.remainingMin)} left` : ""}
        {facts && ["READY", "WAITING"].includes(job.status) ? ` (${facts})` : ""}
      </p>
      {job.percent !== null && (
        <div className={s.bar} role="progressbar" aria-label="Printed" aria-valuenow={job.percent} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ width: `${job.percent}%` }} />
        </div>
      )}
      {["READY", "WAITING"].includes(job.status) && (
        <div className={s.row}>
          {job.status === "READY" && (
            <button className={s.go} disabled={busy || !slot} onClick={() => slot && act("/api/luca/print", { id: job.id, slot: slot.index, color: slot.color })}>
              {slot?.color && <span className={s.dot} style={{ background: slot.color }} />}
              {busy ? "Starting…" : slot ? `Print it in ${slot.name}` : "Pick a colour above"}
            </button>
          )}
          <button className={s.quiet} disabled={busy} onClick={() => act("/api/luca/cancel", { id: job.id })}>
            Remove
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className={s.err}>
          {error}
        </p>
      )}
    </div>
  );
}
