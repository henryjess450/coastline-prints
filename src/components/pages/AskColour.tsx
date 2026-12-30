"use client";
import { useState } from "react";
import type { PageStatus } from "@/lib/pages/prints";
import s from "./print-page.module.css";

type Ask = PageStatus["ask"];
const SAID = { OPEN: "Asked. Henry will see it.", DONE: "It's in the AMS now", NO: "Not this time, sorry" };

/** "Can you put this colour in?", under the spools. `send` gives back an error, or nothing. */
export function AskColour({ ask, send }: { ask: Ask; send: (body: { colour?: string; other?: string; takeBack?: string }) => Promise<string | undefined> }) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const chosen = ask.choices.find((c) => c.id === pick);
  const go = async (body: Parameters<typeof send>[0]) => {
    setBusy(true);
    const err = await send(body);
    setBusy(false);
    setError(err ?? "");
    if (!err && !body.takeBack) {
      setOpen(false);
      setPick(null);
      setOther("");
    }
  };
  return (
    <div className={s.ask}>
      {ask.asked.map((r) => (
        <div key={r.id} className={s.asked}>
          <i style={{ background: r.hex ?? "conic-gradient(#d02020,#f5d020,#2e9e4b,#1f55c8,#7b3fb8,#d02020)" }} />
          <span>
            <b>{r.name}</b>
            <small>{SAID[r.status]}</small>
          </span>
          {r.status === "OPEN" && (
            <button type="button" className={s.quiet} disabled={busy} onClick={() => go({ takeBack: r.id })}>
              Take it back
            </button>
          )}
        </div>
      ))}
      {!open ? (
        <button type="button" className={s.quiet} onClick={() => setOpen(true)}>
          Want a different colour? Ask for it
        </button>
      ) : (
        <form
          className={s.card}
          onSubmit={(e) => {
            e.preventDefault();
            void go(chosen ? { colour: chosen.id } : { other });
          }}
        >
          <p className={s.matchTitle} id="ask-colour">
            Which colour would you like?
          </p>
          <div className={s.askColours} role="radiogroup" aria-labelledby="ask-colour">
            {ask.choices.map((c) => (
              <button key={c.id} type="button" role="radio" aria-checked={pick === c.id} aria-label={c.name} title={c.name} className={s.mini} style={{ background: c.hex }} onClick={() => (setPick(c.id), setOther(""), setError(""))} />
            ))}
          </div>
          <input className={s.input} value={other} maxLength={60} placeholder="Or type another one" aria-label="Another colour" onChange={(e) => (setOther(e.target.value), setPick(null), setError(""))} />
          <div className={s.row}>
            <button className={s.go} disabled={busy || !(chosen || other.trim())}>
              {chosen && <i className={s.dot} style={{ background: chosen.hex }} />}
              {busy ? "Asking…" : chosen || other.trim() ? `Ask for ${chosen?.name ?? other.trim()}` : "Pick a colour"}
            </button>
            <button type="button" className={s.quiet} onClick={() => (setOpen(false), setError(""))}>
              Never mind
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className={s.err}>
          {error}
        </p>
      )}
    </div>
  );
}
