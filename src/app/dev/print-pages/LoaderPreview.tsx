"use client";
import { useEffect, useState } from "react";
import { BenchyScene, PrintLoader } from "@/components/pages/PrintLoader";
import type { RunView, Stage } from "@/lib/pages/runs";

const COLOURS = ["#7B3FB8", "#7CC4F0", "#F2771A", "#2E9E4B", "#FFFFFF", "#111111"];
const STEPS: [Stage, number, string][] = [["find", 5, "Finding"], ["download", 27, "Downloading"], ["slice", 55, "Slicing"], ["send", 84, "Sending"], ["done", 100, "Done"], ["error", 0, "Didn't work"]];

/** A believable trip: seconds in → what the server would say. */
function at(t: number): RunView {
  if (t < 2.5) return { stage: "find", percent: 0 + (t / 2.5) * 10, message: null };
  if (t < 6.5) return { stage: "download", percent: 10 + ((t - 2.5) / 4) * 30, message: null };
  if (t < 11.5) return { stage: "slice", percent: 40 + ((t - 6.5) / 5) * 30, message: null };
  if (t < 17.5) return { stage: "send", percent: 70 + ((t - 11.5) / 6) * 30, message: null };
  return { stage: "done", percent: 100, message: "It's printing!" };
}

export function LoaderPreview() {
  const [color, setColor] = useState(COLOURS[0]);
  const [t, setT] = useState<number | null>(null);
  const playing = t !== null;
  useEffect(() => {
    if (!playing) return;
    const start = performance.now();
    const i = setInterval(() => setT((performance.now() - start) / 1000), 250);
    return () => clearInterval(i);
  }, [playing]);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 200, overflowY: "auto", background: "#09060d", color: "#f4effa", padding: 24 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <button type="button" onClick={() => setT(0)} style={{ background: "#b57bff", color: "#14091f", fontWeight: 700, borderRadius: 12, padding: "12px 20px" }}>
          Play the whole thing
        </button>
        {COLOURS.map((c) => (
          <button key={c} type="button" aria-label={`Filament ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} style={{ width: 36, height: 36, borderRadius: "50%", background: c, border: `3px solid ${c === color ? "#8fd3ff" : "#4b3f5c"}` }} />
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16, marginTop: 24 }}>
        {STEPS.map(([stage, percent, name]) => (
          <figure key={stage} style={{ background: "#15101d", borderRadius: 18, padding: 16, overflow: "hidden" }}>
            <BenchyScene stage={stage} percent={percent} color={color} />
            <figcaption style={{ textAlign: "center", fontWeight: 600, marginTop: 8 }}>{name}</figcaption>
          </figure>
        ))}
      </div>
      {t !== null && <PrintLoader run={at(t)} color={color} title="Articulated Dragon" onClose={() => setT(null)} />}
    </div>
  );
}
