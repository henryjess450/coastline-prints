"use client";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { colorDistance } from "@/lib/model/colors";
import type { FileColour, Instead, PageStatus } from "@/lib/pages/prints";
import type { PreviewMesh } from "@/lib/pages/mesh";
import type { RunView } from "@/lib/pages/runs";
import { AskColour } from "./AskColour";
import { PrintLoader } from "./PrintLoader";
import { PrintWatch } from "./PrintWatch";
import s from "./print-page.module.css";
import w from "./print-watch.module.css";

const SpinModel = dynamic(() => import("./SpinModel"), { ssr: false, loading: () => <p className={s.status}>Getting it ready…</p> });

type Slot = PageStatus["slots"][number];
type Job = PageStatus["jobs"][number];
type Reply = { error?: string; jobId?: string; choose?: "file" | "plate" | "colours" | "look"; mesh?: PreviewMesh; options?: (string | number)[] | FileColour[]; sentTo?: string; instead?: Instead };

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
  // A saved link they pressed Print on; `key` starts the form over with it.
  const [wish, setWish] = useState<{ link: string; key: number }>({ link: "", key: 0 });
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

  const ask = st && (
    <AskColour
      ask={st.ask}
      send={async (body) => {
        const r = await post(`${api}/colour`, body);
        if (!r.error) await load();
        return r.error;
      }}
    />
  );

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
          {ask}
          <NewPrint key={wish.key} first={wish.link} slot={picked} slots={st.slots} over={st.usage.over} begin={begin} onAdded={load} />
        </>
      )}

      {!!st && !st.slots.length && ask}

      {st && (
        <Wishes
          wishes={st.wishes}
          canAdd={!st.slots.length}
          onChange={load}
          onPrint={
            st.slots.length
              ? (link) => {
                  setWish((was) => ({ link, key: was.key + 1 }));
                  document.getElementById("colours")?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
                }
              : undefined
          }
        />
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

type Wish = PageStatus["wishes"][number];

/** Links saved for later. The form only shows while the printer's off: otherwise you save from the box you'd print from. */
export function Wishes({ wishes, canAdd, onPrint, onChange }: { wishes: Wish[]; canAdd: boolean; onPrint?: (link: string) => void; onChange: () => Promise<void> }) {
  const api = useContext(Api);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const act = async (body: unknown) => {
    setBusy(true);
    const r = await post(`${api}/wish`, body);
    await onChange();
    setBusy(false);
    setError(r.error ?? "");
    return !r.error;
  };
  if (!wishes.length && !canAdd) return null;
  return (
    <>
      <h2>Saved for later</h2>
      {canAdd && (
        <form
          className={s.saveRow}
          onSubmit={async (e) => {
            e.preventDefault();
            if (await act({ link })) setLink("");
          }}
        >
          <input className={s.input} aria-label="Link to save" placeholder="Paste a link to print another day" inputMode="url" autoCapitalize="off" autoCorrect="off" value={link} onChange={(e) => setLink(e.target.value)} />
          <button className={s.go} disabled={busy || !link.trim()}>
            Save
          </button>
        </form>
      )}
      {!!wishes.length && (
        <ul className={s.wishes}>
          {wishes.map((x) => (
            <li key={x.id} className={s.wish}>
              {/* eslint-disable-next-line @next/next/no-img-element -- private, already small */}
              {x.photo ? <img src={`${api}/wish?id=${x.id}`} alt="" loading="lazy" /> : <span className={s.noPhoto} aria-hidden />}
              <span className={s.wishName}>
                <a href={x.link} target="_blank" rel="noreferrer">
                  {x.title}
                </a>
                <small>
                  {x.site}
                  <button type="button" className={s.quiet} disabled={busy} aria-label={`Remove ${x.title}`} onClick={() => act({ remove: x.id })}>
                    Remove
                  </button>
                </small>
              </span>
              {onPrint && (
                <button type="button" className={s.pick} onClick={() => onPrint(x.link)}>
                  Print
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className={s.err}>
          {error}
        </p>
      )}
    </>
  );
}

/** The model turning in its colours, and how big it comes out. */
export function Look({ mesh, colours, fallback, scale }: { mesh: PreviewMesh; colours: Record<number, string>; fallback: string; scale: number }) {
  const cm = mesh.mm.map((x) => ((x * (scale || 0)) / 1000).toFixed(1));
  return (
    <figure className={s.look}>
      <div>
        <SpinModel mesh={mesh} colours={colours} fallback={fallback} />
      </div>
      <figcaption>
        {cm[0]} × {cm[1]} × {cm[2]} cm. Drag to turn it.
      </figcaption>
    </figure>
  );
}

/** Each colour in the model, with the spools it can print in. Starts on the closest match. */
export function MatchColours({ colours, slots, slot, busy, mesh, scale = 100, onPrint }: { mesh?: PreviewMesh; scale?: number; colours: FileColour[]; slots: Slot[]; slot: Slot; busy: boolean; onPrint: (colours: string) => void }) {
  // One kind of plastic per print: PLA and PETG don't stick to each other.
  const spools = slots.filter((x) => x.usable && x.material === slot.material);
  const closest = (hex: string | null) => (hex ? [...spools].sort((a, b) => colorDistance(a.color ?? "#888888", hex) - colorDistance(b.color ?? "#888888", hex))[0] : slot).index;
  const [match, setMatch] = useState<Record<number, number>>(() => Object.fromEntries(colours.map((c) => [c.n, closest(c.hex)])));
  const picks = colours.map((c) => ({ n: c.n, spool: spools.find((x) => x.index === match[c.n]) }));
  const count = new Set(picks.map((p) => p.spool?.index)).size;
  return (
    <div style={{ marginTop: 20 }} role="group" aria-label="Match the colours">
      <h3 className={s.matchTitle}>This one has {colours.length} colours</h3>
      <p className={s.status}>Pick a spool for each. They start on the closest match.</p>
      {mesh && <Look mesh={mesh} scale={scale} fallback={slot.color ?? "#888888"} colours={Object.fromEntries(picks.map((p) => [p.n, p.spool?.color ?? "#888888"]))} />}
      <div className={s.match}>
        {colours.map((c) => (
          <div key={c.n} className={s.matchRow}>
            <span className={s.swatch} style={{ background: c.hex ?? "#888888" }} />
            <span className={s.matchName}>
              <b>{c.name}</b>
              <small>{c.share < 0.01 ? "under 1% of it" : `${Math.round(c.share * 100)}% of it`}</small>
            </span>
            <span className={s.matchSpools} role="radiogroup" aria-label={`Spool for ${c.name}`}>
              {spools.map((x) => (
                <button key={x.index} type="button" role="radio" aria-checked={match[c.n] === x.index} aria-label={x.name} title={x.name} className={s.mini} style={{ background: x.color ?? "#888888" }} onClick={() => setMatch((m) => ({ ...m, [c.n]: x.index }))} />
              ))}
            </span>
          </div>
        ))}
      </div>
      <button type="button" className={`${s.go} ${s.wide}`} disabled={busy || picks.some((p) => !p.spool)} onClick={() => onPrint(JSON.stringify(Object.fromEntries(picks.map((p) => [p.n, { slot: p.spool!.index, color: p.spool!.color }]))))}>
        {count > 1 ? `Print it in ${count} colours` : `Print it all in ${picks[0].spool?.name ?? slot.name}`}
      </button>
      {count > 1 && (
        <>
          <p className={s.status}>Changing colours takes longer and uses extra filament.</p>
          <button type="button" className={s.quiet} disabled={busy} onClick={() => onPrint("one")}>
            Print it all in {slot.name} instead
          </button>
        </>
      )}
    </div>
  );
}

/** It found a multicolour one and used that. Here's the way out. */
export function UsingMulti({ using, other, busy, onOther }: { using: string; other: string; busy: boolean; onOther: () => void }) {
  return (
    <div className={s.using}>
      <span>Using the multicolour one: {using}</span>
      <button type="button" className={s.quiet} disabled={busy} onClick={onOther}>
        {other}
      </button>
    </div>
  );
}

function NewPrint({ first, slot, slots, over, begin, onAdded }: { first: string; slot: Slot | null; slots: Slot[]; over: string | null; begin: Begin; onAdded: () => Promise<void> }) {
  const api = useContext(Api);
  const [link, setLink] = useState(first);
  const [file, setFile] = useState<File | null>(null);
  const [scale, setScale] = useState("100");
  const [supports, setSupports] = useState("auto");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<{ kind: "file" | "plate"; options: (string | number)[]; pick?: string; look?: boolean } | null>(null);
  // The one they're looking at in 3D before printing it.
  const [look, setLook] = useState<{ mesh: PreviewMesh; pick?: string; plate?: string } | null>(null);
  const [match, setMatch] = useState<{ colours: FileColour[]; mesh?: PreviewMesh; pick?: string; plate?: string } | null>(null);
  // What it went with by itself (a multicolour version), and the version you picked over that.
  const [instead, setInstead] = useState<Instead | null>(null);
  const [version, setVersion] = useState("");
  const [drag, setDrag] = useState(false);

  const forget = () => {
    setAsk(null);
    setMatch(null);
    setLook(null);
    setInstead(null);
    setVersion("");
  };

  const choose = (f: File | null | undefined) => {
    if (!f) return;
    setFile(f);
    setLink("");
    forget();
    setError("");
  };

  const add = async (extra: { pick?: string; plate?: string; colours?: string; version?: string; look?: "1" } = {}) => {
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
    for (const [k, v] of Object.entries({ version, ...extra })) if (v) form.set(k, v);
    setBusy(true);
    setError("");
    const r = await upload(`${api}/start`, form, (part) => file && run.say({ stage: "download", percent: 10 + Math.round(part * 28), message: null }));
    setBusy(false);
    if (r.error) {
      setError(r.error);
      return run.say({ stage: "error", percent: 0, message: r.error });
    }
    if (r.choose) {
      run.say(null);
      setInstead(r.instead ?? null);
      if (extra.version) setVersion(extra.version);
    }
    if (r.choose === "colours") {
      setAsk(null);
      setLook(null);
      return setMatch({ colours: r.options as FileColour[], mesh: r.mesh, pick: extra.pick, plate: extra.plate });
    }
    setMatch(null);
    setLook(null);
    if (r.choose === "look") {
      setAsk(null);
      return setLook({ mesh: r.mesh!, pick: extra.pick, plate: extra.plate });
    }
    if (r.choose) return setAsk({ kind: r.choose, options: (r.options ?? []) as (string | number)[], pick: extra.pick, look: !!extra.look });
    forget();
    setLink("");
    setFile(null);
    await onAdded();
  };

  const saveIt = async () => {
    setBusy(true);
    const r = await post(`${api}/wish`, { link });
    setBusy(false);
    setError(r.error ?? "");
    if (r.error) return;
    forget();
    setLink("");
    await onAdded();
  };

  return (
    <>
      <h2>What do you want to print?</h2>
      <form
        className={s.card}
        onSubmit={(e) => {
          e.preventDefault();
          void add({ pick: look?.pick, plate: look?.plate });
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
            forget();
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
        {look && slot && <Look mesh={look.mesh} scale={Number(scale)} colours={{}} fallback={slot.color ?? "#888888"} />}
        {!match && <button className={`${s.go} ${s.wide}`} disabled={busy || !!over || !slot || (!file && !link.trim())}>
          {slot?.color && !over && <span className={s.dot} style={{ background: slot.color }} />}
          {over ? "No prints left" : slot ? `Print it in ${slot.name}` : "Pick a colour first"}
        </button>}
        {!match && (file || link.trim()) && (
          <div className={s.row}>
            {!look && slot && !over && (
              <button type="button" className={s.quiet} disabled={busy} onClick={() => add({ look: "1" })}>
                See it in 3D first
              </button>
            )}
            {!file && (
              <button type="button" className={s.quiet} disabled={busy} onClick={saveIt}>
                Save it for later
              </button>
            )}
          </div>
        )}
        {instead && (match || ask || look) && (
          <UsingMulti
            using={instead.using}
            other={instead.files ? "Choose another file" : "Use the usual version"}
            busy={busy}
            onOther={() => {
              setInstead(null);
              if (!instead.files) return void add({ version: instead.version, look: "1" });
              setMatch(null);
              setLook(null);
              setAsk({ kind: "file", options: instead.files, look: true });
            }}
          />
        )}
        {match && slot && !over && <MatchColours key={`${version}${slot.material}${match.colours.map((c) => c.n)}`} colours={match.colours} slots={slots} slot={slot} busy={busy} mesh={match.mesh} scale={Number(scale)} onPrint={(colours) => add({ pick: match.pick, plate: match.plate, colours })} />}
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
                <button key={o} type="button" className={s.pick} disabled={busy} onClick={() => add({ ...(ask.kind === "file" ? { pick: String(o) } : { pick: ask.pick, plate: String(o) }), look: ask.look ? "1" : undefined })}>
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
    if (!slot && !job.matched) return;
    const run = begin({ color: job.matched ? job.color : slot!.color, title: job.title });
    const r = await post(`${api}/print`, { id: job.id, slot: slot?.index ?? 0, color: slot?.color ?? null, run: run.id });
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
        {job.colors.map((c, i) => (
          <span key={i} className={s.dot} style={{ background: c, display: "inline-block", verticalAlign: "-4px", marginRight: i === job.colors.length - 1 ? 7 : -5, borderColor: "#57436f" }} />
        ))}
        {job.text}
        {job.percent !== null && ` ${job.percent}%`}
        {job.remainingMin ? `, ${mins(job.remainingMin)} left` : ""}
        {facts && ["READY", "WAITING"].includes(job.status) ? ` (${facts})` : ""}
      </p>
      {job.doneAround && <p>Yours should be done around {job.doneAround}.</p>}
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
            <button className={s.go} disabled={busy || (!slot && !job.matched)} onClick={again}>
              {slot?.color && !job.matched && <span className={s.dot} style={{ background: slot.color }} />}
              {job.matched ? "Print it" : slot ? `Print it in ${slot.name}` : "Pick a colour above"}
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
