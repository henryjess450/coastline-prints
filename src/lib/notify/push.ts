import "server-only";
import { generateVAPIDKeys, sendNotification, WebPushError } from "web-push";
import { logError } from "@/lib/api";
import { db } from "@/lib/db";
import { processOutbox } from "./outbox";

/*
 * Notifications for the Coastline Admin app: phones and computers where you
 * pressed "Turn on" in Admin > Settings. They go through the outbox like
 * emails, so one that can't be delivered is tried again.
 */

export type PushMessage = { title: string; body: string; /** Admin page it opens. */ url: string; /** A newer one with the same tag replaces it. */ tag?: string };

const KEY = "push-keys";
/** Who is sending, for Apple and Google. Apple refuses anything that is not a real https address. */
const SUBJECT = "https://coastlineprints.ca";

/** The site's own key pair, made the first time it's needed. A new pair would silently disconnect every phone. */
async function keys(): Promise<{ publicKey: string; privateKey: string }> {
  const read = async () => db.setting.findUnique({ where: { key: KEY } }).then((r) => (r ? (JSON.parse(r.value) as { publicKey: string; privateKey: string }) : null));
  const saved = await read();
  if (saved) return saved;
  await db.setting.create({ data: { key: KEY, value: JSON.stringify(generateVAPIDKeys()) } }).catch(() => {}); // someone else just made it
  return (await read())!;
}

export const pushPublicKey = async () => (await keys()).publicKey;

/** Queue a notification to every device. Never throws: a print or an order must not fail over this. */
export async function pushOwner(message: PushMessage, dedupeKey?: string) {
  try {
    if (!(await db.pushDevice.count())) return;
    await db.outboxJob.create({ data: { kind: "push", template: "push", payload: JSON.stringify({ orderId: "", message }), dedupeKey } });
    void processOutbox().catch((err) => logError("push:send", err));
  } catch (err) {
    if ((err as { code?: string }).code !== "P2002") logError("push:queue", err); // P2002: already sent this one
  }
}

/** Sends to all devices (or one). Devices that turned it off are forgotten. Throws only if nobody could be reached. */
export async function deliverPush(message: PushMessage, onlyId?: string) {
  const devices = await db.pushDevice.findMany({ where: onlyId ? { id: onlyId } : {} });
  if (!devices.length) return 0;
  const { publicKey, privateKey } = await keys();
  const results = await Promise.allSettled(
    devices.map((d) =>
      sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(message), {
        vapidDetails: { subject: SUBJECT, publicKey, privateKey },
        TTL: 12 * 3600,
        urgency: "high",
        timeout: 15_000,
      }),
    ),
  );
  let sent = 0, gone = 0;
  let problem: unknown;
  for (const [i, r] of results.entries()) {
    if (r.status === "fulfilled") sent++;
    else if (r.reason instanceof WebPushError && [404, 410].includes(r.reason.statusCode)) {
      gone++;
      await db.pushDevice.deleteMany({ where: { id: devices[i].id } });
    } else problem = r.reason;
  }
  if (!sent && gone < devices.length) throw new Error(`Notification not delivered: ${problem instanceof WebPushError ? `${problem.statusCode} ${problem.body}`.slice(0, 200) : problem}`);
  return sent;
}
