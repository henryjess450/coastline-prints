"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { deletePageAction, saveMakerworldTokenAction, savePageAction, type PageInput } from "@/app/admin/page-actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { usage } from "@/lib/pages/limits";
import { cn } from "@/lib/cn";
import { FilamentUsed } from "./FilamentUsed";

export type PageRow = { id: string; slug: string; name: string; email: string | null; active: boolean; hasPassword: boolean; url: string; used: Awaited<ReturnType<typeof usage>> };

const input = "h-11 w-full min-w-0 rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-accent-line focus:shadow-[0_0_0_4px_var(--accent-soft)]";
const quiet = "min-h-8 text-sm text-muted underline-offset-4 hover:text-fg hover:underline";

export function PrintPagesPanel({ pages, makerworld }: { pages: PageRow[]; makerworld: { savedAt: string | null } | null }) {
  const [adding, setAdding] = useState(false);
  // Filament and print counts keep up while something prints. What you're typing stays put.
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => document.hidden || router.refresh(), 10_000);
    return () => clearInterval(t);
  }, [router]);
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">Print pages</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted">Give someone their own page to see the AMS colours and print on the A1 Mini, up to the limits you set. Their prints wait for a clear plate and are done by 9:15 pm, and orders go first.</p>
        </div>
        {!adding && <Button onClick={() => setAdding(true)}>New print page</Button>}
      </header>
      {adding && (
        <Card className="p-5">
          <h2 className="mb-4 font-display text-lg font-bold">New print page</h2>
          <PageForm onDone={() => setAdding(false)} />
        </Card>
      )}
      {pages.map((p) => (
        <PageCard key={p.id} page={p} />
      ))}
      {!pages.length && !adding && <p className="text-sm text-muted">No print pages yet.</p>}
      <MakerWorld saved={makerworld} />
    </div>
  );
}

function PageCard({ page }: { page: PageRow }) {
  const router = useRouter();
  const [open, setOpen] = useState<"edit" | "filament" | "delete" | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const u = page.used;
  const state = !page.active ? "Off" : !page.hasPassword ? "Needs a password" : "On";
  const toggle = (what: typeof open) => setOpen(open === what ? null : what);
  return (
    <Card className="space-y-4 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold">{page.name}</h2>
          <a href={page.url} className="break-all text-sm text-accent-text underline-offset-2 hover:underline">
            {page.url.replace(/^https?:\/\//, "")}
          </a>
        </div>
        <span className={cn("text-sm font-medium", state === "On" ? "text-success" : state === "Off" ? "text-faint" : "text-warning")}>{state}</span>
      </div>
      <dl className="grid gap-4 sm:grid-cols-3">
        <Meter label={`Prints in ${u.month}`} used={u.thisMonth} max={u.maxPerMonth} />
        <Meter label="Prints in total" used={u.total} max={u.maxPrints} />
        <div>
          <dt className="text-xs text-muted">Filament</dt>
          <dd className="font-medium">
            {u.gramsThisMonth} g <span className="text-sm font-normal text-muted">in {u.month}, {u.grams} g in total</span>
          </dd>
        </div>
      </dl>
      <div className="flex flex-wrap gap-x-5 gap-y-1">
        <button
          type="button"
          className={quiet}
          onClick={async () => {
            await navigator.clipboard.writeText(page.url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy link"}
        </button>
        <button type="button" className={quiet} aria-expanded={open === "edit"} onClick={() => toggle("edit")}>
          Edit
        </button>
        <button type="button" className={quiet} aria-expanded={open === "filament"} onClick={() => toggle("filament")}>
          Filament by colour
        </button>
        <button type="button" className={quiet} aria-expanded={open === "delete"} onClick={() => toggle("delete")}>
          Delete
        </button>
      </div>
      {open === "edit" && <PageForm page={page} onDone={() => setOpen(null)} />}
      {open === "filament" && <FilamentUsed months={u.months} />}
      {open === "delete" && (
        <div className="flex flex-wrap items-center gap-4">
          <p className="text-sm">Delete {page.name}&apos;s page? Prints of theirs that are waiting won&apos;t run.</p>
          <Button
            disabled={pending}
            onClick={() =>
              start(async () => {
                await deletePageAction(page.id);
                router.refresh();
              })
            }
          >
            {pending ? "Deleting…" : "Delete page"}
          </Button>
        </div>
      )}
    </Card>
  );
}

function Meter({ label, used, max }: { label: string; used: number; max: number | null }) {
  const full = max !== null && used >= max;
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-medium">
        {used} <span className="text-sm font-normal text-muted">{max === null ? "(no limit)" : `of ${max}`}</span>
        {max !== null && (
          <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-elev">
            <span className={cn("block h-full", full ? "bg-warning" : "bg-accent")} style={{ width: `${max ? Math.min(100, (used / max) * 100) : 100}%` }} />
          </span>
        )}
      </dd>
    </div>
  );
}

function PageForm({ page, onDone }: { page?: PageRow; onDone: () => void }) {
  const router = useRouter();
  const [f, setF] = useState<PageInput>({ name: page?.name ?? "", slug: page?.slug ?? "", password: "", email: page?.email ?? "", maxPrints: page?.used.maxPrints?.toString() ?? "", maxPerMonth: page?.used.maxPerMonth?.toString() ?? "", active: page?.active ?? true });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const field = (k: "name" | "slug" | "password" | "email" | "maxPrints" | "maxPerMonth", label: string, hint: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <input className={cn(input, "mt-1")} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} {...extra} />
      <span className="mt-1 block text-xs text-muted">{hint}</span>
    </label>
  );
  const number = { type: "number", min: 0, step: 1, inputMode: "numeric", placeholder: "No limit" } as const;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await savePageAction(page?.id ?? null, f);
          if (!r.ok) return setError(r.error ?? "That didn't work.");
          router.refresh();
          onDone();
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {field("name", "Who it's for", "Says hi to them on the page.", { required: true, maxLength: 40 })}
        {field("slug", "Link", `/for/${f.slug || "their-name"}`, { maxLength: 40, placeholder: "From the name" })}
        {field("maxPerMonth", "Prints per month", "Starts over on the 1st.", number)}
        {field("maxPrints", "Prints in total", "The most they can ever print. Failed prints don't count.", number)}
        {field("password", page?.hasPassword ? "New password" : "Password", page?.hasPassword ? "Leave empty to keep it. A new one logs them out." : "At least 8 characters.", { type: "password", autoComplete: "new-password", required: !page })}
        {field("email", "Their email", "Gets the live status page when they ask for it. Empty hides that button.", { type: "email", autoComplete: "off", maxLength: 200 })}
        <label className="flex items-center gap-3 self-center text-sm">
          <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          Page is on
        </label>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : page ? "Save" : "Make the page"}
        </Button>
        <button type="button" className={quiet} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The login MakerWorld links download with, shared by every page. */
function MakerWorld({ saved }: { saved: { savedAt: string | null } | null }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <Card className="p-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await saveMakerworldTokenAction(value);
            setMsg({ ok: r.ok, text: r.ok ? "Connected." : (r.error ?? "That didn't work.") });
            if (r.ok) setValue("");
            router.refresh();
          });
        }}
      >
        <label>
          <span className="font-display text-lg font-bold">MakerWorld login</span>
          <span className="mb-3 mt-1 block max-w-2xl text-sm text-muted">
            {saved ? `Connected${saved.savedAt ? ` since ${new Date(saved.savedAt).toLocaleDateString("en-CA", { timeZone: "America/Vancouver", month: "short", day: "numeric" })}` : ""}, so MakerWorld links work on every page. Paste a new one when it runs out.` : 'MakerWorld only gives files to someone logged in, so its links need yours. Log in at makerworld.com on a computer, open the browser\'s developer tools > Application (Storage in Safari) > Cookies, and copy the value of "token".'}
          </span>
          <span className="flex gap-2">
            <input className={input} type="password" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} required />
            <Button type="submit" disabled={pending || !value}>
              {pending ? "Checking…" : "Save"}
            </Button>
          </span>
        </label>
        {msg && (
          <p role="status" className={cn("mt-2 text-sm", msg.ok ? "text-success" : "text-danger")}>
            {msg.text}
          </p>
        )}
      </form>
    </Card>
  );
}
