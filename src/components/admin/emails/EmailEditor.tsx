"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { previewEmailAction, resetEmailAction, saveEmailAction, sendTestEmailAction } from "@/app/admin/email-actions";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { EmailDef } from "@/lib/email/copy/types";

const box = "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-accent-line";

/** Edit one email: a box per piece of wording, {placeholder} chips, and a live preview with made-up data. */
export function EmailEditor({ def, saved }: { def: EmailDef; saved: Record<string, string> }) {
  const names = Object.keys(def.fields);
  const start = () => Object.fromEntries(names.map((n) => [n, saved[n] ?? def.fields[n].default]));
  const [fields, setFields] = useState<Record<string, string>>(start);
  const [savedFields, setSavedFields] = useState<Record<string, string>>(start);
  const [variant, setVariant] = useState<string | undefined>(def.variants?.[0]?.id);
  const [preview, setPreview] = useState<{ to: string; subject: string; html: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start_] = useTransition();
  const focused = useRef<{ name: string; el: HTMLInputElement | HTMLTextAreaElement } | null>(null);
  const dirty = names.some((n) => fields[n] !== savedFields[n]);

  // Live preview, a moment after typing stops.
  useEffect(() => {
    const t = setTimeout(async () => {
      const r = await previewEmailAction(def.key, variant, fields);
      if (r.ok) {
        setPreview(r);
        setPreviewError(null);
      } else setPreviewError(r.error);
    }, 350);
    return () => clearTimeout(t);
  }, [def.key, variant, fields]);

  // Warn before leaving with unsaved wording.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (name: string, value: string) => setFields((f) => ({ ...f, [name]: value }));

  /** Puts {name} where the cursor is in the last box you were in. */
  function insert(v: string) {
    const f = focused.current;
    if (!f) return;
    const { el, name } = f;
    const at = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? at;
    const next = el.value.slice(0, at) + `{${v}}` + el.value.slice(end);
    set(name, next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(at + v.length + 2, at + v.length + 2);
    });
  }

  const say = (ok: boolean, text: string) => setStatus({ ok, text });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-5">
        <header>
          <h1 className="text-2xl font-semibold">{def.name}</h1>
          <p className="mt-1 text-sm text-muted">
            To {def.to.toLowerCase() === "you" ? "you" : def.to.toLowerCase()}. {def.when}
          </p>
        </header>

        {Object.keys(def.vars).length > 0 && (
          <div>
            <div className="mb-1.5 text-xs font-medium text-muted">Fill-ins (click a box, then a fill-in to add it)</div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(def.vars).map(([v, about]) => (
                <button
                  key={v}
                  type="button"
                  title={about}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insert(v)}
                  className="rounded-full border border-line bg-surface px-2.5 py-1 font-mono text-xs hover:border-accent-line"
                >
                  {`{${v}}`}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-4">
          {names.map((name) => {
            const f = def.fields[name];
            const changed = fields[name].trim() !== f.default.trim();
            const common = {
              value: fields[name],
              placeholder: f.default,
              onFocus: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => (focused.current = { name, el: e.currentTarget }),
              onSelect: (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => (focused.current = { name, el: e.currentTarget }),
              className: box,
            };
            return (
              <label key={name} className="block">
                <span className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-muted">
                  <span>{f.label}</span>
                  {changed && (
                    <button type="button" onClick={() => set(name, f.default)} className="text-muted underline-offset-2 hover:text-fg hover:underline">
                      Use original
                    </button>
                  )}
                </span>
                {f.long ? (
                  <textarea {...common} rows={Math.min(8, Math.max(2, Math.ceil(fields[name].length / 70) + fields[name].split("\n").length - 1))} onChange={(e) => set(name, e.target.value)} />
                ) : (
                  <input {...common} onChange={(e) => set(name, e.target.value)} />
                )}
                {f.hint && <span className="mt-1 block text-xs text-faint">{f.hint}</span>}
              </label>
            );
          })}
          <p className="text-xs text-faint">A blank line in a big box starts a new paragraph. A box left empty uses the original wording.</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            disabled={pending || !dirty}
            onClick={() =>
              start_(async () => {
                const r = await saveEmailAction(def.key, fields);
                if (r.ok) {
                  setSavedFields(fields);
                  say(true, "Saved. The next one sent uses this wording.");
                } else say(false, r.error ?? "Couldn't save.");
              })
            }
          >
            {pending ? "Saving…" : "Save"}
          </Button>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start_(async () => {
                const r = await sendTestEmailAction(def.key, variant, fields);
                say(r.ok, r.ok ? (r.message ?? "Sent.") : (r.error ?? "Couldn't send."));
              })
            }
          >
            Send me a test
          </Button>
          <Button
            variant="ghost"
            disabled={pending}
            onClick={() => {
              if (!confirm("Put every box back to the original wording?")) return;
              start_(async () => {
                await resetEmailAction(def.key);
                const original = Object.fromEntries(names.map((n) => [n, def.fields[n].default]));
                setFields(original);
                setSavedFields(original);
                say(true, "Back to the original wording.");
              });
            }}
          >
            Reset all
          </Button>
          {status && <span className={cn("text-sm", status.ok ? "text-success" : "text-danger")}>{status.text}</span>}
        </div>
      </div>

      <div className="lg:sticky lg:top-4 lg:self-start">
        {def.variants && def.variants.length > 1 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {def.variants.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setVariant(v.id)}
                className={cn("rounded-full border px-3 py-1 text-sm", variant === v.id ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface text-muted hover:text-fg")}
              >
                {v.label}
              </button>
            ))}
          </div>
        )}
        <div className="overflow-hidden rounded-2xl border border-line bg-surface">
          <div className="border-b border-line px-4 py-2.5 text-sm">
            <div className="truncate">
              <span className="text-muted">Subject: </span>
              <span className="font-medium">{preview?.subject ?? "…"}</span>
            </div>
            <div className="truncate text-xs text-faint">To: {preview?.to ?? "…"} · made-up example</div>
          </div>
          {previewError ? (
            <p className="p-4 text-sm text-danger">{previewError}</p>
          ) : (
            <iframe title="Email preview" srcDoc={preview?.html ?? ""} sandbox="allow-popups" className="h-[75vh] w-full bg-white" />
          )}
        </div>
      </div>
    </div>
  );
}
