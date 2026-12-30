"use client";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Benchy, type BenchyColors } from "@/components/brand/Benchy";
import type { RunView, Stage } from "@/lib/pages/runs";
import s from "./print-loader.module.css";

/*
 * The wait between "print it" and the printer: a Benchy in the chosen filament.
 *   finding      a searchlight looks for a dotted Benchy
 *   downloading  strips of filament drop in and it fills up from the bottom
 *   slicing      it splits into layers and closes again
 *   sending      it sails to the printer, as far along as the file really is
 * The percentage is the server's. Every loop ends where it starts.
 */

const LABEL: Record<Stage, string> = { find: "Finding the model", download: "Downloading it", slice: "Slicing it into layers", send: "Sending it to the printer", done: "Done", error: "That didn't work" };

const chan = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const mix = (hex: string, to: number, k: number) => `#${chan(hex).map((v) => Math.round(v + (to - v) * k).toString(16).padStart(2, "0")).join("")}`;

/** One filament, so one colour: only the light on it changes. */
export function benchyIn(hex: string): BenchyColors {
  const [r, g, b] = chan(hex);
  const dark = 0.299 * r + 0.587 * g + 0.114 * b < 60;
  return dark ? { hull: mix(hex, 255, 0.16), hullDark: mix(hex, 255, 0.08), cabin: mix(hex, 255, 0.28), cabinDark: mix(hex, 255, 0.12) } : { hull: hex, hullDark: mix(hex, 0, 0.3), cabin: mix(hex, 255, 0.22), cabinDark: mix(hex, 0, 0.16) };
}

/** Moves the number smoothly and never so fast that a step can't be seen. */
function useShown(target: number) {
  const [shown, setShown] = useState(0);
  const goal = useRef(target);
  useEffect(() => {
    goal.current = target;
  }, [target]);
  // One clock for the whole trip: starting it again on each report would lose time.
  useEffect(() => {
    let raf = 0, last = performance.now(), now = 0;
    const tick = (t: number) => {
      const dt = Math.min(1, Math.max(0, (t - last) / 1000));
      last = t;
      const gap = goal.current - now;
      if (gap > 0) {
        now += Math.min(gap, Math.max(4, Math.min(24, gap * 2.5)) * dt);
        setShown(now);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return shown;
}

export function PrintLoader({ run, color, title, uploading, onClose, after }: { run: RunView; color: string | null; title?: string; uploading?: boolean; onClose?: () => void; after?: ReactNode }) {
  const failed = run.stage === "error";
  const shown = useShown(failed ? 0 : run.percent);
  const seen: Stage = failed ? "error" : shown < 10 ? "find" : shown < 40 ? "download" : shown < 70 ? "slice" : shown < 99.9 || run.stage !== "done" ? "send" : "done";
  const over = seen === "done" || failed;
  // Let the Benchy land on the plate, then swap to the real thing.
  const [landed, setLanded] = useState(false);
  useEffect(() => {
    if (seen !== "done") return;
    const t = setTimeout(() => setLanded(true), 2600);
    return () => clearTimeout(t);
  }, [seen]);
  if (landed && after)
    return (
      <div className={s.box} role="dialog" aria-modal="true" aria-label="Your print">
        {after}
      </div>
    );
  return (
    <div className={s.box} role="dialog" aria-modal="true" aria-label="Getting your print ready">
      <BenchyScene stage={seen} percent={shown} color={color ?? "#b57bff"} />
      {!failed && (
        <div className={s.number} aria-hidden>
          {Math.round(shown)}
          <span>%</span>
        </div>
      )}
      <div className={s.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown)} aria-label="Progress" hidden={failed}>
        <i style={{ width: `${shown}%`, background: benchyIn(color ?? "#b57bff").cabin }} />
      </div>
      <p className={s.label} role="status">
        {over ? (run.message ?? LABEL[seen]) : seen === "find" && uploading ? "Getting your file" : seen === "download" && uploading ? "Uploading it" : LABEL[seen]}
      </p>
      {title && !failed && <p className={s.title}>{title}</p>}
      {onClose && (
        <button type="button" className={over ? s.done : s.hide} onClick={onClose}>
          {failed ? "Go back" : over ? "Lovely" : "Hide this"}
        </button>
      )}
    </div>
  );
}

const TOP = -130, BOTTOM = 11, BANDS = 9;

export function BenchyScene({ stage, percent, color }: { stage: Stage; percent: number; color: string }) {
  const id = useId().replace(/[^\w-]/g, "");
  const paint = benchyIn(color);
  const boat = <Benchy colors={paint} porthole={<circle cx="44" cy="-28" r="7.5" fill="#09060d" stroke={paint.cabin} strokeWidth="3.5" />} />;
  const ghost = stage === "error";
  // Built up while it downloads and slices, whole by the time it sails.
  const built = stage === "find" ? 0 : stage === "download" ? ((percent - 10) / 30) * 0.94 + 0.06 : stage === "error" ? 0 : 1;
  const level = BOTTOM - (BOTTOM - TOP) * built;
  const trip = stage === "done" ? 1 : stage === "send" ? (percent - 70) / 30 : 0;
  const sailing = stage === "send" || stage === "done";
  const place = sailing ? `translate(${62 + trip * 196}px, ${219 - trip * 18}px) scale(${0.72 - trip * 0.14})` : "translate(180px, 214px) scale(1.2)";
  return (
    <svg viewBox="0 0 360 260" className={s.scene} data-stage={stage} aria-hidden>
      <defs>
        <clipPath id={`${id}-built`}>
          <rect x="-90" y={level} width="180" height={BOTTOM - level + 4} />
        </clipPath>
        {Array.from({ length: BANDS }, (_, i) => {
          const h = (BOTTOM - TOP + 4) / BANDS;
          return (
            <clipPath key={i} id={`${id}-b${i}`}>
              <rect x="-90" y={TOP - 1 + i * h} width="180" height={h + 0.4} />
            </clipPath>
          );
        })}
        <linearGradient id={`${id}-fade`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0.35" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </linearGradient>
        <linearGradient id={`${id}-shore`} x1="0" x2="1">
          <stop offset="0" stopColor="#000" />
          <stop offset="0.15" stopColor="#000" stopOpacity="0" />
        </linearGradient>
        <mask id={`${id}-deep`} maskUnits="userSpaceOnUse" x="0" y="190" width="212" height="70">
          <rect x="0" y="190" width="212" height="70" fill={`url(#${id}-fade)`} />
          <rect x="0" y="190" width="212" height="70" fill={`url(#${id}-shore)`} />
        </mask>
        <mask id={`${id}-light`}>
          <circle className={s.light} r="46" cx="0" cy="-60" fill="#fff" />
        </mask>
      </defs>

      <g className={s.all} data-done={stage === "done" || undefined}>
      <g className={s.boat} style={{ transform: place, transition: sailing ? "transform 0.35s linear" : undefined }}>
        <g className={ghost ? s.tipped : stage === "send" ? s.bob : undefined}>
          {/* The dotted plan of it, until it's filled in */}
          {(stage === "find" || stage === "download" || ghost) && (
            <g className={s.plan}>
              <Plan />
            </g>
          )}
          {stage === "find" && (
            <>
              <g mask={`url(#${id}-light)`} opacity="0.9">
                {boat}
              </g>
              <circle className={s.light} r="46" cx="0" cy="-60" fill="#fff" fillOpacity="0.06" stroke="#8fd3ff" strokeWidth="2.5" />
            </>
          )}
          {stage === "download" && (
            <>
              <g clipPath={`url(#${id}-built)`}>{boat}</g>
              {[0, 1, 2, 3].map((i) => (
                <rect key={i} className={s.strip} style={{ animationDelay: `${i * -0.35}s`, ["--to" as string]: `${level - 4}px` }} x={[-34, 6, -14, 22][i]} y="0" width="26" height="5" rx="2.5" fill={i % 2 ? paint.cabin : paint.hull} />
              ))}
            </>
          )}
          {stage === "slice" &&
            Array.from({ length: BANDS }, (_, i) => (
              // Lifted apart from the bottom up, and each slides a little its own way.
              <g key={i} className={s.band} style={{ ["--dx" as string]: `${i % 2 ? 9 : -9}px`, ["--dy" as string]: `${(i - BANDS + 1) * 4.2}px` }}>
                <g clipPath={`url(#${id}-b${i})`}>{boat}</g>
              </g>
            ))}
          {sailing && (
            <>
              {stage === "send" && [0, 1, 2].map((i) => <circle key={i} className={s.puff} style={{ animationDelay: `${i * -0.7}s` }} cx="-14" cy="-134" r="7" fill="#dfe8f1" />)}
              {boat}
            </>
          )}
        </g>
      </g>

      {/* Water, as far as the printer and fading out below */}
      <g className={s.sea} data-on={stage === "send" || undefined} mask={`url(#${id}-deep)`}>
        <path className={s.wave} d={wave(206)} fill="#8fd3ff" fillOpacity="0.3" />
        <path className={`${s.wave} ${s.slow}`} d={wave(212)} fill="#8fd3ff" fillOpacity="0.4" />
      </g>
      <g className={s.printer} data-on={sailing || undefined}>
        <A1Mini printing={stage === "done"} color={paint.cabin ?? color} />
      </g>
      </g>
    </svg>
  );
}

/** Waves 40 wide, one extra on the left, so sliding by exactly one looks endless. */
const wave = (y: number) => `M-40 ${y} ${Array.from({ length: 8 }, () => "q10 -7 20 0 t20 0").join(" ")} V270 H-40 Z`;

/** The outline alone, dotted. */
function Plan() {
  return (
    <g fill="none" stroke="#8d7aa8" strokeWidth="2.5" strokeDasharray="0.1 6.5" strokeLinecap="round">
      <path d="M-70 -24 Q-10 -26 46 -46 Q66 -52 70 -42 Q66 -10 36 4 Q18 10 -40 10 Q-66 10 -70 -6 Z" />
      <path d="M-30 -28 V-90 M30 -90 V-42 M-12 -30 V-66 A12 12 0 0 1 12 -66 V-36" />
      <rect x="-36" y="-104" width="74" height="12" rx="6" />
      <rect x="-22" y="-126" width="16" height="22" rx="5" />
      <circle cx="44" cy="-28" r="7.5" />
    </g>
  );
}

/** A little A1 Mini: base, one post, the arm and its head, and the plate the Benchy ends up on. */
function A1Mini({ printing, color }: { printing: boolean; color: string }) {
  return (
    <g>
      <rect x="206" y="222" width="138" height="20" rx="7" fill="#d9d5e0" />
      <rect x="213" y="227" width="26" height="9" rx="3" fill="#5b5168" />
      <rect x="318" y="84" width="17" height="142" rx="5" fill="#bdb6c8" />
      <rect x="210" y="96" width="122" height="13" rx="6" fill="#d9d5e0" />
      <rect x="204" y="207" width="110" height="8" rx="3" fill="#6d6180" />
      <rect x="248" y="214" width="22" height="9" fill="#8d8499" />
      <g className={printing ? s.head : undefined}>
        <rect x="243" y="88" width="32" height="30" rx="6" fill="#f3f0f7" />
        <path d="M253 118 h12 l-4 7 h-4 Z" fill={color} />
      </g>
    </g>
  );
}
