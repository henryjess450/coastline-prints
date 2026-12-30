"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { WatchView } from "@/lib/pages/watch";
import { benchyIn } from "./PrintLoader";
import w from "./print-watch.module.css";

const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The camera, how far the print is and when it's done, kept up to date. */
export function PrintWatch({ token, first = null, children }: { token: string; first?: WatchView | null; children?: ReactNode }) {
  const [view, setView] = useState<WatchView | null>(first);
  const [gone, setGone] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  useEffect(() => {
    let on = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/watch/${token}`, { cache: "no-store" });
        if (!on) return;
        if (r.status === 404) setGone(true);
        else if (r.ok) setView((await r.json()) as WatchView);
      } catch {
        /* ask again */
      }
    };
    const soon = setTimeout(load, 0);
    const t = setInterval(() => document.hidden || void load(), 3000);
    return () => {
      on = false;
      clearTimeout(soon);
      clearInterval(t);
    };
  }, [token]);

  // Look for a newer photo every half second (the camera takes one about every 2.5 s).
  const camera = !!view?.camera;
  useEffect(() => {
    if (!camera) return;
    let on = true, after = "", shown: string | null = null;
    void (async () => {
      while (on) {
        const start = Date.now();
        if (!document.hidden) {
          try {
            const r = await fetch(`/api/watch/${token}/photo?after=${after}`, { cache: "no-store" });
            if (r.status === 200) {
              const next = URL.createObjectURL(await r.blob());
              if (!on) return URL.revokeObjectURL(next);
              after = r.headers.get("X-Photo") ?? "";
              setPhoto(next);
              if (shown) setTimeout(URL.revokeObjectURL, 1000, shown);
              shown = next;
            }
          } catch {
            /* try again */
          }
        }
        await wait(Math.max(0, 500 - (Date.now() - start)));
      }
    })();
    return () => {
      on = false;
    };
  }, [camera, token]);

  return <WatchCard view={view} photo={photo} gone={gone}>{children}</WatchCard>;
}

export function WatchCard({ view, photo, gone, children }: { view: WatchView | null; photo: string | null; gone?: boolean; children?: ReactNode }) {
  if (gone) return <p className={w.big}>This link has expired.</p>;
  const done = view?.status === "DONE";
  const percent = done ? 100 : view?.percent;
  return (
    <div className={w.watch}>
      {(view?.camera || photo) && (
        <div className={w.photo}>
          {/* eslint-disable-next-line @next/next/no-img-element -- a live photo, not a file */}
          {photo ? <img src={photo} alt="The print bed" /> : <span>Opening the camera…</span>}
          {photo && <em>{view?.camera ? "Live" : "Last photo"}</em>}
        </div>
      )}
      <h1 className={w.title}>{view?.title ?? "Your print"}</h1>
      <p className={w.text} role="status">
        {view?.text ?? "Checking…"}
      </p>
      {percent !== null && percent !== undefined && (
        <>
          <div className={w.bar} role="progressbar" aria-label="Printed" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <i style={{ width: `${percent}%`, background: benchyIn(view?.color ?? "#b57bff").cabin }} />
          </div>
          <dl className={w.facts}>
            <div>
              <dt>Printed</dt>
              <dd>{percent}%</dd>
            </div>
            {!!view?.remainingMin && (
              <div>
                <dt>Time left</dt>
                <dd>{mins(view.remainingMin)}</dd>
              </div>
            )}
            {view?.eta && (
              <div>
                <dt>Done around</dt>
                <dd>{view.eta}</dd>
              </div>
            )}
          </dl>
        </>
      )}
      {percent == null && view?.eta && <p className={w.text}>Should be done around {view.eta}</p>}
      {children}
    </div>
  );
}
