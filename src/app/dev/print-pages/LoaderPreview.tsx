"use client";
import { materials } from "@config/materials";
import { AskColour } from "@/components/pages/AskColour";
import { useEffect, useState } from "react";
import { BenchyScene, PrintLoader } from "@/components/pages/PrintLoader";
import type { PreviewMesh } from "@/lib/pages/mesh";
import { Look, MatchColours, UsingMulti, Wishes } from "@/components/pages/PrintPageApp";
import p from "@/components/pages/print-page.module.css";
import { WatchCard } from "@/components/pages/PrintWatch";
import w from "@/components/pages/print-watch.module.css";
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

/** A drawn stand-in for the camera: a new "photo" every 2.5 seconds, like the real one. */
function standIn(n: number, color: string) {
  const h = 20 + (n % 40) * 4;
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#3a3640"/><path d="M120 300 L200 210 H440 L520 300 Z" fill="#6f6a78"/><rect x="${280 - h / 8}" y="${262 - h}" width="${80 + h / 4}" height="${h}" rx="6" fill="${color}"/><rect x="${210 + ((n * 67) % 200)}" y="${226 - h}" width="46" height="34" rx="5" fill="#d9d5e0"/><rect y="${212 - h}" width="640" height="14" fill="#8d8499"/><text x="620" y="34" text-anchor="end" font-family="sans-serif" font-size="18" fill="#fff">made-up photo ${n + 1}</text></svg>`)}`;
}

function CameraPreview({ color, onClose }: { color: string; onClose?: () => void }) {
  const [n, setN] = useState(0);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setN((x) => x + 1), 2500);
    return () => clearInterval(t);
  }, []);
  const percent = Math.min(99, 1 + n);
  return (
    <WatchCard photo={standIn(n, color)} view={{ title: "Articulated Dragon", status: "PRINTING", text: "Printing", color, percent, remainingMin: Math.max(1, 134 - n), eta: "8:45 pm", camera: true }}>
      {onClose && (
        <div className={w.row}>
          {sent ? (
            <p role="status">Sent to l•••@example.com</p>
          ) : (
            <button type="button" className={w.go} onClick={() => setSent(true)}>
              Email me with a status page
            </button>
          )}
          <button type="button" className={w.quiet} onClick={onClose}>
            Back to my prints
          </button>
        </div>
      )}
    </WatchCard>
  );
}

const spool = (index: number, name: string, color: string, material: "PLA" | "PETG" = "PLA") => ({ index, name, color, material, label: `Slot ${index + 1}`, type: material, empty: false, remain: 60, usable: true });
const SPOOLS = [spool(0, "Black", "#161616"), spool(1, "White", "#FFFFFF"), spool(2, "Red", "#D02020"), spool(3, "Purple", "#7B3FB8")];

/** DEV: /dev/print-pages?match shows matching a model's colours to the spools. */
/** Asking for a colour, answered on the spot. */
export function AskPreview() {
  const [asked, setAsked] = useState<{ id: string; name: string; hex: string | null; status: "OPEN" | "NO" }[]>([{ id: "1", name: "Orange PLA", hex: "#f2771a", status: "NO" }]);
  const choices = materials.filter((m) => m.id !== "PLA-CF").flatMap((m) => m.colors.map((c) => ({ id: `${m.id}:${c.id}`, name: `${c.name} ${m.id}`, hex: c.hex })));
  return (
    <div className={p.shell}>
      <div className={p.wrap}>
        <h2>Pick a colour</h2>
        <AskColour
          ask={{ asked, choices }}
          send={async (b) => {
            const c = choices.find((x) => x.id === b.colour);
            setAsked((was) => (b.takeBack ? was.filter((x) => x.id !== b.takeBack) : [{ id: String(Date.now()), name: c?.name ?? b.other ?? "", hex: c?.hex ?? null, status: "OPEN" }, ...was]));
            return undefined;
          }}
        />
      </div>
    </div>
  );
}

/** DEV: /dev/print-pages?look shows the 3D preview in each spool's colour, and the saved links. */
export function LookPreview({ mesh }: { mesh: PreviewMesh }) {
  const [spool, setSpool] = useState(SPOOLS[3]);
  const [said, setSaid] = useState("");
  return (
    <div className={p.shell}>
      <div className={p.wrap}>
        <h2>What do you want to print?</h2>
        <div className={p.card}>
          <Look mesh={mesh} colours={{}} fallback={spool.color} scale={100} />
          <div className={p.askColours} style={{ marginTop: 0 }}>
            {SPOOLS.map((x) => (
              <button key={x.index} type="button" aria-label={x.name} className={p.mini} style={{ background: x.color }} onClick={() => setSpool(x)} />
            ))}
          </div>
          <button type="button" className={`${p.go} ${p.wide}`}>
            <span className={p.dot} style={{ background: spool.color }} />
            Print it in {spool.name}
          </button>
        </div>
        <Wishes
          canAdd={false}
          onPrint={setSaid}
          onChange={async () => {}}
          wishes={[
            { id: "1", title: "Articulated Dragon", link: "https://makerworld.com/en/models/1", site: "makerworld.com", photo: false },
            { id: "2", title: "Cable clip for a desk edge, no supports needed", link: "https://www.printables.com/model/2", site: "printables.com", photo: false },
          ]}
        />
        <p className={p.status}>{said}</p>
      </div>
    </div>
  );
}

export function MatchPreview({ mesh }: { mesh: PreviewMesh }) {
  const [said, setSaid] = useState("");
  return (
    <div className={p.shell}>
      <div className={p.wrap}>
        <h2>What do you want to print?</h2>
        <div className={p.card}>
          <div className={p.input} style={{ display: "flex", alignItems: "center" }}>makerworld.com/en/models/12345</div>
          <div style={{ height: 16 }} />
          <UsingMulti using="3 colours 0.2mm layer, 2 walls, 15% infill" other="Use the usual version" busy={false} onOther={() => setSaid("usual")} />
          <MatchColours mesh={mesh} slots={SPOOLS} slot={SPOOLS[3]} busy={false} onPrint={setSaid} colours={[{ n: 2, hex: "#FFFFFF", name: "White", share: 0.34 }, { n: 1, hex: "#DE4343", name: "Red", share: 0.33 }, { n: 4, hex: "#3F8E43", name: "Green", share: 0.18 }, { n: 3, hex: "#000000", name: "Black", share: 0.004 }]} />
        </div>
        <p className={p.status}>{said}</p>
      </div>
    </div>
  );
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
      {t !== null && <PrintLoader run={at(t)} color={color} title="Articulated Dragon" onClose={() => setT(null)} after={<CameraPreview color={color} onClose={() => setT(null)} />} />}
    </div>
  );
}
