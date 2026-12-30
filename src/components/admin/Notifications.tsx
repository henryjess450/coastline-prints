"use client";
import { useEffect, useState, useTransition } from "react";
import { removePushDevice, savePushDevice, testPushDevice } from "@/app/admin/push-actions";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";

type State = "checking" | "off" | "on" | "blocked" | "add-to-home" | "unsupported";

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function deviceName() {
  const ua = navigator.userAgent;
  if (isIos()) return /iPhone/.test(ua) ? "iPhone" : "iPad";
  if (/Android/.test(ua)) return "Android";
  return /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : "Computer";
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/**
 * Turns notifications on or off for the phone or computer you're using.
 * `compact` (Today) is a one-line nudge that goes away once they're on.
 */
export function Notifications({ publicKey, compact = false }: { publicKey: string; compact?: boolean }) {
  const [state, setState] = useState<State>("checking");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let stop = false;
    void (async () => {
      const found = await (async (): Promise<State> => {
        // iPhones only offer notifications to pages opened from the Home Screen.
        if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return isIos() ? "add-to-home" : "unsupported";
        if (Notification.permission === "denied") return "blocked";
        const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
        return sub && Notification.permission === "granted" ? "on" : "off";
      })().catch((): State => "off");
      if (!stop) setState(found);
    })();
    return () => {
      stop = true;
    };
  }, []);

  const run = (fn: () => Promise<{ ok: boolean; text: string } | null>) =>
    start(async () => {
      try {
        setNote(await fn());
      } catch (e) {
        setNote({ ok: false, text: e instanceof Error ? e.message : "That didn't work. Try again." });
      }
    });

  const turnOn = () =>
    run(async () => {
      // Asked first, straight from the press: Safari ignores it otherwise.
      if ((await Notification.requestPermission()) !== "granted") {
        setState(Notification.permission === "denied" ? "blocked" : "off");
        return null;
      }
      await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      const reg = await navigator.serviceWorker.ready;
      const old = await reg.pushManager.getSubscription();
      if (old) await old.unsubscribe();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      const saved = await savePushDevice(sub.toJSON(), deviceName());
      if (!saved.ok) return { ok: false, text: saved.error ?? "That didn't save." };
      setState("on");
      const test = await testPushDevice(sub.endpoint);
      return test.ok ? { ok: true, text: "On. A test one is on its way." } : { ok: false, text: test.error ?? "The test didn't send." };
    });

  const withSub = (fn: (sub: PushSubscription) => Promise<{ ok: boolean; text: string } | null>) =>
    run(async () => {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) return fn(sub);
      setState("off");
      return null;
    });

  if (compact && (state === "checking" || state === "unsupported" || (state === "on" && !note))) return null;

  return (
    <div className={cn("flex flex-wrap items-center gap-3 text-sm", compact && "rounded-2xl border border-line bg-surface px-4 py-3")}>
      {state === "off" && (
        <>
          {compact && <span>Get a notification when someone prints or orders.</span>}
          <Button size="sm" disabled={pending} onClick={turnOn}>
            {pending ? "Turning on…" : "Turn on notifications"}
          </Button>
        </>
      )}
      {state === "on" && !compact && (
        <>
          <span className="font-medium text-success">On for this device</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              withSub(async (sub) => {
                const r = await testPushDevice(sub.endpoint);
                return r.ok ? { ok: true, text: "Sent." } : { ok: false, text: r.error ?? "It didn't send." };
              })
            }
          >
            Send a test
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={pending}
            onClick={() =>
              withSub(async (sub) => {
                await removePushDevice(sub.endpoint);
                await sub.unsubscribe();
                setState("off");
                return null;
              })
            }
          >
            Turn off
          </Button>
        </>
      )}
      {state === "add-to-home" && (
        <p>
          <span className="font-semibold">To get notifications on an iPhone:</span> open this page in Safari, tap Share, then Add to Home Screen. Open the new Admin icon, and press Turn on notifications there.
        </p>
      )}
      {state === "blocked" && <p>Notifications are blocked for this site. Allow them in {isIos() ? "Settings > Notifications > Admin" : "the browser's settings for this site"}, then come back.</p>}
      {state === "unsupported" && <p className="text-muted">This browser can&apos;t do notifications.</p>}
      {note && <span className={note.ok ? "text-success" : "text-danger"}>{note.text}</span>}
    </div>
  );
}
