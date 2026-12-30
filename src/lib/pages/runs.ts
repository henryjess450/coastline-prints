import "server-only";

/*
 * Live progress for the loading screen: one "run" per press of the button,
 * named by the browser. In memory: a restart forgets it, and the page falls
 * back to its list of prints.
 */
export type Stage = "find" | "download" | "slice" | "send" | "done" | "error";
export type RunView = { stage: Stage; percent: number; message: string | null; job?: string };

type Run = { pageId: string; stage: Stage; part: number; message: string | null; job?: string; at: number };
const g = globalThis as unknown as { __printRuns?: Map<string, Run> };
const runs: Map<string, Run> = (g.__printRuns ??= new Map());

/** Where each step sits on the 0-100 bar. */
const SPAN: Record<Stage, [number, number]> = { find: [0, 10], download: [10, 40], slice: [40, 70], send: [70, 100], done: [100, 100], error: [0, 0] };
const ORDER: Stage[] = ["find", "download", "slice", "send", "done", "error"];

export type Report = (stage: Stage, part?: number, message?: string, job?: string) => void;

export function startRun(id: string, pageId: string): Report {
  for (const [k, r] of runs) if (Date.now() - r.at > 30 * 60_000) runs.delete(k);
  const run: Run = { pageId, stage: "find", part: 0, message: null, at: Date.now() };
  runs.set(id, run);
  return (stage, part = 0, message, job) => {
    // Only ever forwards: late news from an earlier step is ignored.
    if (ORDER.indexOf(stage) < ORDER.indexOf(run.stage)) return;
    run.part = stage === run.stage ? Math.max(run.part, part) : part;
    run.stage = stage;
    run.message = message ?? null;
    run.job = job;
    run.at = Date.now();
  };
}

export function viewRun(id: string, pageId: string): RunView | null {
  const r = runs.get(id);
  if (!r || r.pageId !== pageId) return null;
  const [a, b] = SPAN[r.stage];
  return { stage: r.stage, percent: Math.round(a + (b - a) * Math.min(1, Math.max(0, r.part))), message: r.message, ...(r.job && { job: r.job }) };
}
