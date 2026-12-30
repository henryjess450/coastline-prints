"use client";
import Link from "next/link";
import { useState } from "react";
import { Notifications } from "@/components/admin/Notifications";
import { PlateClear } from "@/components/admin/printing/PlateClear";
import { AmsSlots } from "@/components/admin/printing/AmsEditor";
import { FilamentUsed } from "@/components/admin/printing/FilamentUsed";
import { QueueOrder, type JobRow } from "@/components/admin/printing/PrintNowPanel";
import { JobStarter, type Slot } from "@/components/admin/printing/JobStarter";
import { PrintProgressCard } from "@/components/orders/LivePrint";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";

export type Tab = "spools" | "schedule" | "ams" | "weekend" | "live" | "filament" | "alerts" | "plate" | "line";
const TABS: { id: Tab; label: string }[] = [
  { id: "spools", label: "1 · Spool pick saves" },
  { id: "schedule", label: "2 · Schedule a print" },
  { id: "ams", label: "3 · AMS colours" },
  { id: "weekend", label: "4 · 7:30 am / 9 am weekends" },
  { id: "live", label: "5 · Live status for customers" },
  { id: "filament", label: "6 · Filament used" },
  { id: "alerts", label: "7 · Problem emails" },
  { id: "plate", label: "8 · Plate button and notifications" },
  { id: "line", label: "9 · Move the queue" },
];

const slots: Slot[] = [
  { index: 0, label: "Slot 1", type: "PLA", color: "#C0C0C0", name: "PLA Silk Silver", remain: 72, empty: false },
  { index: 1, label: "Slot 2", type: "PLA", color: "#FFFFFF", name: "PLA Basic", remain: 40, empty: false },
  { index: 2, label: "Slot 3", type: "PLA", color: "#1E66B0", name: "PLA Basic", remain: 88, empty: false },
  { index: 3, label: "Slot 4", type: "PETG", color: "#222222", name: "PETG HF", remain: null, empty: false },
];
const palette = [
  { type: "PLA", colors: [{ name: "Silver", hex: "#C0C0C0" }, { name: "White", hex: "#FFFFFF" }, { name: "Ocean Blue", hex: "#1E66B0" }, { name: "Red Matte", hex: "#C8322B" }, { name: "Black", hex: "#1A1A1A" }] },
  { type: "PETG", colors: [{ name: "Black", hex: "#222222" }, { name: "Clear", hex: "#E8EEF2" }] },
  { type: "PLA-CF", colors: [] },
  { type: "TPU", colors: [] },
];
const want = { type: "PLA", color: "#C0C0C0", name: "Silver LightLab" };
const fake = async () => ({ ok: true, message: "Saved. (preview)" });

const waiting = [
  { id: "a", title: "CP-1234 dragon.stl", time: "2 h 10 min", startAfter: null, soon: { starts: "2:10 pm", done: "4:30 pm" } },
  { id: "b", title: "Luca Arduini: Folding Knife Trainer", time: "3 h 40 min", startAfter: "2026-12-31T15:30:00Z", soon: { starts: "4:40 pm", done: "8:30 pm" } },
  { id: "c", title: "Luca Arduini: Hunger games flint striker", time: "55 min", startAfter: "2026-12-31T15:30:00Z", soon: { starts: "Thu 7:30 am", done: "Thu 8:35 am" } },
].map((j) => ({ ...j, photo: "/icon.png" }) as JobRow);

function LinePreview() {
  const [line, setLine] = useState(waiting);
  return (
    <QueueOrder
      line={line}
      pending={false}
      onMove={(id, to) =>
        setLine((l) => {
          const i = l.findIndex((j) => j.id === id), rest = l.filter((j) => j.id !== id);
          rest.splice(to === "first" ? 0 : i + (to === "up" ? -1 : 1), 0, l[i]);
          return rest;
        })
      }
    />
  );
}

function Header({ title, meta, status }: { title: string; meta: string; status: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <div>
        <div className="text-lg font-medium">{title}</div>
        <div className="text-xs text-muted">{meta}</div>
      </div>
      <span className="text-sm font-medium text-accent-text">{status}</span>
    </div>
  );
}

export function PrintingPreview({ tab, emails, weekend }: { tab: Tab; emails: { kind: string; to: string; subject: string; html: string }[]; weekend: { when: string; result: string }[] }) {
  const [email, setEmail] = useState(0);
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
      <h1 className="font-display text-2xl font-bold">Printing changes (preview)</h1>
      <p className="text-sm text-muted">The real components with sample data. Nothing here talks to the printer.</p>
      <nav className="mt-4 flex flex-wrap gap-1.5">
        {TABS.map((t) => (
          <Link key={t.id} href={`?tab=${t.id}`} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", tab === t.id ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-accent-line")}>
            {t.label}
          </Link>
        ))}
      </nav>

      <div className="mt-6 space-y-4">
        {tab === "spools" && (
          <Card className="space-y-3 p-5">
            <Header title="LL-2611-4V5M Village (Silver)" meta="Order · about 2 h 36 min · 82 g · starts Mon 7:30 a.m." status="Waiting to start" />
            <JobStarter filaments={[]} want={want} slots={slots} saved={[0]} onPick={fake} cameraSrc={null} anyTimeUntil="9:15 pm" goLabel="Start now" onGo={fake} />
          </Card>
        )}

        {tab === "schedule" && (
          <>
            <p className="text-sm text-muted">A new print: choose “At a set time” and Go becomes “Schedule it”.</p>
            <Card className="space-y-3 p-5">
              <Header title="CP-2611-AB2C dragon.stl" meta="Order · about 3 h 20 min · 84 g" status="Waiting for your yes" />
              <JobStarter filaments={[]} want={{ type: "PLA", color: "#1E66B0", name: "Ocean Blue PLA" }} slots={slots} schedule cameraSrc={null} anyTimeUntil="9:15 pm" onGo={fake} />
            </Card>
            <p className="text-sm text-muted">A waiting print: see when it starts, move it, or go back to “as soon as it can”.</p>
            <Card className="space-y-3 p-5">
              <Header title="LL-2611-4V5M Village (Silver)" meta="Order · about 2 h 36 min · 82 g" status="Waiting to start" />
              <JobStarter filaments={[]} want={want} slots={slots} saved={[0]} onPick={fake} schedule scheduledAt="2026-11-30T15:00:00Z" onSchedule={fake} cameraSrc={null} anyTimeUntil="9:15 pm" goLabel="Start now" onGo={fake} />
            </Card>
          </>
        )}

        {tab === "plate" && (
          <Card className="space-y-5 p-5">
            <PlateClear printerId="a1-mini" saved={false} />
            <PlateClear printerId="a1-mini" saved />
            <Notifications publicKey="BPreview" compact />
            <Notifications publicKey="BPreview" />
          </Card>
        )}

        {tab === "ams" && (
          <Card className="p-5">
            <AmsSlots printerId="a1-mini" slots={slots} loaded={0} palette={palette} online />
            <p className="mt-3 text-xs text-faint">Tap a slot to open the editor. (Save would try the real printer, so it fails here.)</p>
          </Card>
        )}

        {tab === "weekend" && (
          <Card className="p-5">
            <h2 className="font-display text-lg font-bold">Morning start</h2>
            <p className="text-sm text-muted">Nothing starts before 7:30 am on weekdays (9:00 am on weekends) or if it would still be running at 9:15 pm.</p>
            <ul className="mt-3 divide-y divide-line text-sm">
              {weekend.map((w) => (
                <li key={w.when} className="flex justify-between gap-3 py-2">
                  <span>{w.when}</span>
                  <span className="font-medium">{w.result}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-faint">Worked out live by the real window code.</p>
          </Card>
        )}

        {tab === "live" && (
          <>
            <p className="text-sm text-muted">On the customer&apos;s order page (refreshes every 20 s) and on the status lookup.</p>
            <PrintProgressCard p={{ total: 1, done: 0, printing: { percent: 43, remainingMin: 88, paused: false }, nextStart: null }} />
            <PrintProgressCard p={{ total: 2, done: 0, printing: null, nextStart: "2026-11-30T15:00:00Z" }} />
            <PrintProgressCard p={{ total: 1, done: 1, printing: null, nextStart: null }} />
          </>
        )}

        {tab === "filament" && (
          <FilamentUsed
            months={[
              { month: "2026-11", label: "November 2026", total: 1840, rows: [
                { type: "PLA", color: "#C0C0C0", name: "PLA Silk Silver", grams: 820, prints: 10 },
                { type: "PLA", color: "#FFFFFF", name: "PLA Basic", grams: 540, prints: 7 },
                { type: "PLA", color: "#1E66B0", name: "PLA Basic", grams: 310, prints: 4 },
                { type: "PETG", color: "#222222", name: "PETG HF", grams: 170, prints: 2 },
              ] },
              { month: "2026-10", label: "October 2026", total: 950, rows: [{ type: "PLA", color: "#FFFFFF", name: "PLA Basic", grams: 950, prints: 12 }] },
              { month: "2026-09", label: "September 2026", total: 0, rows: [] },
            ]}
          />
        )}

        {tab === "alerts" && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {emails.map((e, i) => (
                <button key={e.kind} type="button" onClick={() => setEmail(i)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", i === email ? "border-accent bg-accent-soft" : "border-line bg-surface")}>
                  {e.kind}
                </button>
              ))}
            </div>
            <p className="font-mono text-xs">To: {emails[email].to} · Subject: {emails[email].subject}</p>
            <iframe title="Email" srcDoc={emails[email].html} className="h-[560px] w-full rounded-2xl border border-line bg-white" />
          </>
        )}
      </div>
      {tab === "line" && <LinePreview />}
    </div>
  );
}
