"use server";
import { requireAdmin } from "@/lib/admin/auth";
import { db } from "@/lib/db";
import { deliverPush } from "@/lib/notify/push";

/* Admin app notifications: turning them on and off for a phone or computer. */

type Sub = { endpoint?: string; keys?: { p256dh?: string; auth?: string } };

export async function savePushDevice(sub: Sub, label: string) {
  await requireAdmin();
  const endpoint = sub.endpoint ?? "", p256dh = sub.keys?.p256dh ?? "", auth = sub.keys?.auth ?? "";
  if (!/^https:\/\/\S{10,1000}$/.test(endpoint) || !p256dh || !auth) return { ok: false, error: "This browser didn't give a notification address. Try again." };
  const data = { p256dh: p256dh.slice(0, 200), auth: auth.slice(0, 100), label: label.slice(0, 40) || "Device" };
  await db.pushDevice.upsert({ where: { endpoint }, create: { endpoint, ...data }, update: data });
  return { ok: true };
}

export async function removePushDevice(endpoint: string) {
  await requireAdmin();
  await db.pushDevice.deleteMany({ where: { endpoint } });
  return { ok: true };
}

export async function testPushDevice(endpoint: string) {
  await requireAdmin();
  const d = await db.pushDevice.findUnique({ where: { endpoint } });
  if (!d) return { ok: false, error: "This device isn't saved. Turn notifications off and on again." };
  try {
    const sent = await deliverPush({ title: "It works!", body: "This is what a Coastline notification looks like.", url: "/admin", tag: "test" }, d.id);
    return sent ? { ok: true } : { ok: false, error: "This device stopped taking notifications. Turn them on again." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
