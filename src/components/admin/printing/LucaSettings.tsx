"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveLucaPasswordAction, saveMakerworldTokenAction } from "@/app/admin/luca-actions";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

const input = "h-11 w-full min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 text-sm outline-none focus:border-accent-line focus:shadow-[0_0_0_4px_var(--accent-soft)]";

/** Luca's page: his password, and the MakerWorld login its links download with. */
export function LucaSettings({ password, makerworld, tokenSavedAt }: { password: boolean; makerworld: boolean; tokenSavedAt: string | null }) {
  return (
    <Card className="space-y-5 p-5">
      <div>
        <h2 className="font-display text-lg font-bold">Luca&apos;s page</h2>
        <p className="mt-1 text-sm text-muted">
          <a href="/luca" className="text-accent-text underline underline-offset-2">
            /luca
          </a>{" "}
          shows the AMS colours and lets Luca start a print. His prints wait for a clear plate and end by the cutoff, like orders, and orders go first.
        </p>
      </div>
      <Secret label="Password" status={password ? "Set. A new one logs him out everywhere." : "Not set, so nobody can open the page yet."} autoComplete="new-password" save={saveLucaPasswordAction} />
      <Secret
        label="MakerWorld login"
        status={makerworld ? `Connected${tokenSavedAt ? ` since ${new Date(tokenSavedAt).toLocaleDateString("en-CA", { timeZone: "America/Vancouver", month: "short", day: "numeric" })}` : ""}. Paste a new one when it runs out.` : "Needed for MakerWorld links. Log in at makerworld.com on a computer, open the browser's developer tools > Application (Storage in Safari) > Cookies, and copy the value of \"token\"."}
        autoComplete="off"
        save={saveMakerworldTokenAction}
      />
    </Card>
  );
}

function Secret({ label, status, autoComplete, save }: { label: string; status: string; autoComplete: string; save: (v: string) => Promise<{ ok: boolean; error?: string }> }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await save(value);
          setMsg(r.ok ? { ok: true, text: "Saved." } : { ok: false, text: r.error ?? "That didn't work." });
          if (r.ok) setValue("");
          router.refresh();
        });
      }}
    >
      <label className="block">
        <span className="text-sm font-medium">{label}</span>
        <span className="mb-2 block text-xs text-muted">{status}</span>
        <span className="flex gap-2">
          <input className={input} type="password" autoComplete={autoComplete} value={value} onChange={(e) => setValue(e.target.value)} required />
          <Button type="submit" disabled={pending || !value}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </span>
      </label>
      {msg && (
        <p role="status" className={`mt-2 text-sm ${msg.ok ? "text-success" : "text-danger"}`}>
          {msg.text}
        </p>
      )}
    </form>
  );
}
