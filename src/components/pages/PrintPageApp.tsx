"use client";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { PageStatus } from "@/lib/pages/prints";
import type { RunView } from "@/lib/pages/runs";
import { PrintLoader } from "./PrintLoader";
import { PrintWatch } from "./PrintWatch";
import s from "./print-page.module.css";
import w from "./print-watch.module.css";

type Slot = PageStatus["slots"][number];
type Job = PageStatus["jobs"][number];
type Reply = { error?: string; jobId?: string; choose?: "file" | "plate"; options?: (string | number)[]; sentTo?: string };

/** Where this page's API is: "/api/for/<slug>". */
const Api = createContext("");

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

/** Posts a form and says how much of it has gone up (fetch can't). */
function upload(url: string, form: FormData, onPart: (part: number) => void): Promise<Reply> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.responseType = "json";
    x.upload.onprogress = (e) => e.lengthComputable && onPart(e.loaded / e.total);
    x.onload = () => {
      const body = (x.response ?? {}) as Reply;
      if (x.status === 401) location.reload();
      resolve(x.status < 300 ? body : { error: body.error ?? "That didn't work. Try again." });
    };
    x.onerror = () => resolve({ error: "No connection. Try again." });
    x.send(form);
  });
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("");

type Loading = { id: string; color: string | null; title?: string; uploading?: boolean };
/** Puts up the loading screen for a run; `say` moves it along from this side. */
type Begin = (l: Omit<Loading, "id">) => { id: string; say: (v: RunView | null) => void };

const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

export function PrintPageApp({ slug, name, loggedIn }: { slug: string; name: string; loggedIn: boolean }) {
  return (
    <Api value={`/api/for/${slug}`}>
      <div className={s.shell}>{loggedIn ? <Printer name={name} /> : <Login name={name} />}</div>
    </Api>
  );
}

function Login({ name }: { name: string }) {
  const api = useContext(Api);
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
        const r = await post(`${api}/login`, { password });
        setBusy(false);
        if (r.error) setError(r.error);
        else router.refresh();
      }}
    >
      <h1>Hi {name}</h1>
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

function Printer({ name }: { name: string }) {
  const api = useContext(Api);
  const [st, setSt] = useState<PageStatus | null>(null);
  const [lost, setLost] = useState(false);
  const [slot, setSlot] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`${api}/status`, { cache: "no-store" });
      if (r.status === 401) return location.reload();
      if (!r.ok) throw new Error();
      setSt((await r.json()) as PageStatus);
      setLost(false);
    } catch {
      setLost(true);
    }
  }, [api]);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(() => document.hidden || void load(), 5000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [load]);

  // The loading screen: ask how the current run is going until it's over.
  const [loading, setLoading] = useState<Loading | null>(null);
  const [run, setRun] = useState<RunView>(START);
  const begin: Begin = useCallback((l) => {
    const id = newId();
    setRun(START);
    setLoading({ ...l, id });
    return { id, say: (v) => (v ? setRun((was) => (v.stage === "error" || v.percent >= was.percent ? v : was)) : setLoading(null)) };
  }, []);
  const over = run.stage === "done" || run.stage === "error";
  const runId = loading?.id;
  useEffect(() => {
    if (!runId || over) return;
    const t = setInterval(async () => {
      try {
        const r = (await (await fetch(`${api}/progress?run=${runId}`, { cache: "no-store" })).json()) as { run?: RunView | null };
        if (r.run) setRun((was) => (r.run!.stage === "error" || r.run!.percent >= was.percent ? r.run! : was));
      } catch {
        /* ask again */
      }
    }, 400);
    return () => clearInterval(t);
  }, [api, runId, over]);

  const close = () => {
    setLoading(null);
    void load();
  };
  // Its status link comes with the list of prints.
  const runJob = st?.jobs.find((j) => j.id === run.job);
  const ended = run.stage === "done";
  useEffect(() => {
    if (!ended) return;
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [ended, load]);

  const picked = st?.slots.find((x) => x.index === slot && x.usable) ?? null;
  const line = lost
    ? "Lost the connection, trying again…"
    : !st
      ? "Checking the printer…"
      : { offline: "The printer is off right now.", out: "The printer is out of service right now.", free: "The printer is free.", busy: `The printer is busy${st.remainingMin ? ` for about ${mins(st.remainingMin)}` : ""}. You can still line one up.` }[st.printer];

  return (
    <div className={s.wrap}>
      {loading && (
        <PrintLoader
          run={run}
          color={loading.color}
          title={loading.title}
          uploading={loading.uploading}
          onClose={close}
          after={
            runJob?.watch && (
              <PrintWatch token={runJob.watch}>
                <EmailMe job={runJob.id} can={!!st?.canEmail} onClose={close} />
              </PrintWatch>
            )
          }
        />
      )}
      <div className={s.top}>
        <h1>Hi {name}</h1>
        <button className={s.quiet} onClick={async () => (await send(`${api}/login`, { method: "DELETE" }), location.reload())}>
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
          <NewPrint slot={picked} over={st.usage.over} begin={begin} onAdded={load} />
        </>
      )}

      {!!st?.jobs.length && (
        <>
          <h2>Your prints</h2>
          <div className={s.jobs}>
            {st.jobs.map((j) => (
              <JobCard key={j.id} job={j} slot={picked} begin={begin} onChange={load} />
            ))}
          </div>
        </>
      )}

      {st && <Used u={st.usage} />}
    </div>
  );
}

/** The buttons under the camera. The email only ever goes to the address set in the admin. */
function EmailMe({ job, can, onClose }: { job: string; can: boolean; onClose: () => void }) {
  const api = useContext(Api);
  const [state, setState] = useState<{ busy?: boolean; sentTo?: string; error?: string }>({});
  return (
    <div className={w.row}>
      {can && !state.sentTo && (
        <button
          type="button"
          className={w.go}
          disabled={state.busy}
          onClick={async () => {
            setState({ busy: true });
            const r = await post(`${api}/email`, { id: job });
            setState(r.error ? { error: r.error } : { sentTo: r.sentTo });
          }}
        >
          {state.busy ? "Sending…" : "Email me with a status page"}
        </button>
      )}
      {state.sentTo && <p role="status">Sent to {state.sentTo}</p>}
      <button type="button" className={w.quiet} onClick={onClose}>
        Back to my prints
      </button>
      {state.error && (
        <p role="alert" className={w.err}>
          {state.error}
        </p>
      )}
    </div>
  );
}

const START: RunView = { stage: "find", percent: 0, message: null };

/** Prints and filament so far, against the limits (if there are any). */
function Used({ u }: { u: PageStatus["usage"] }) {
  const of = (n: number, max: number | null) => (max === null ? `${n} print${n === 1 ? "" : "s"}` : `${n} of ${max} prints`);
  const most = Math.max(1, ...u.spools.map((x) => x.grams));
  return (
    <>
      <h2>What you&apos;ve used</h2>
      <div className={s.card}>
        <dl className={s.used}>
          <div>
            <dt>{u.month}</dt>
            <dd>{of(u.thisMonth, u.maxPerMonth)}</dd>
            <dd>{u.gramsThisMonth} g of filament</dd>
          </div>
          <div>
            <dt>All together</dt>
            <dd>{of(u.total, u.maxPrints)}</dd>
            <dd>{u.grams} g of filament</dd>
          </div>
        </dl>
        {u.spools.map((x) => (
          <div key={`${x.type}${x.color}`} className={s.spent}>
            <span className={s.dot} style={{ background: x.color ?? "transparent", borderColor: "#57436f" }} />
            <span className={s.bar} style={{ marginTop: 0 }}>
              <i style={{ width: `${(x.grams / most) * 100}%`, background: x.color ?? undefined }} />
            </span>
            <span>
              {x.type} {x.grams} g
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function NewPrint({ slot, over, begin, onAdded }: { slot: Slot | null; over: string | null; begin: Begin; onAdded: () => Promise<void> }) {
  const api = useContext(Api);
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [scale, setScale] = useState("100");
  const [supports, setSupports] = useState("auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<{ kind: "file" | "plate"; options: (string | number)[]; pick?: string } | null>(null);
  const [drag, setDrag] = useState(false);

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
    const run = begin({ color: slot.color, title: file?.name, uploading: !!file });
    form.set("run", run.id);
    form.set("slot", String(slot.index));
    form.set("color", slot.color ?? "");
    form.set("scale", scale);
    form.set("supports", supports);
    for (const [k, v] of Object.entries(extra)) if (v) form.set(k, v);
    setBusy(true);
    setError("");
    const r = await upload(`${api}/start`, form, (part) => file && run.say({ stage: "download", percent: 10 + Math.round(part * 28), message: null }));
    setBusy(false);
    if (r.error) {
      setError(r.error);
      return run.say({ stage: "error", percent: 0, message: r.error });
    }
    if (r.choose) run.say(null);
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
          className={`${s.drop} ${drag ? s.over : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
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
        <button className={`${s.go} ${s.wide}`} disabled={busy || !!over || !slot || (!file && !link.trim())}>
          {slot?.color && !over && <span className={s.dot} style={{ background: slot.color }} />}
          {over ? "No prints left" : slot ? `Print it in ${slot.name}` : "Pick a colour first"}
        </button>
        {over && <p className={s.status}>{over}</p>}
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

function JobCard({ job, slot, begin, onChange }: { job: Job; slot: Slot | null; begin: Begin; onChange: () => Promise<void> }) {
  const api = useContext(Api);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const again = async () => {
    if (!slot) return;
    const run = begin({ color: slot.color, title: job.title });
    const r = await post(`${api}/print`, { id: job.id, slot: slot.index, color: slot.color, run: run.id });
    if (r.error) run.say({ stage: "error", percent: 0, message: r.error });
  };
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
      {job.status === "PRINTING" && job.watch && (
        <div className={s.row}>
          <a className={s.go} href={`/watch/${job.watch}`}>
            Watch it live
          </a>
        </div>
      )}
      {["READY", "WAITING"].includes(job.status) && (
        <div className={s.row}>
          {job.status === "READY" && (
            <button className={s.go} disabled={busy || !slot} onClick={again}>
              {slot?.color && <span className={s.dot} style={{ background: slot.color }} />}
              {slot ? `Print it in ${slot.name}` : "Pick a colour above"}
            </button>
          )}
          <button className={s.quiet} disabled={busy} onClick={() => act(`${api}/cancel`, { id: job.id })}>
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
