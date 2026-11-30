import { NextResponse } from "next/server";
import { apiError } from "@/lib/api";
import { orderPrintProgress } from "@/lib/bambu/progress";
import { db } from "@/lib/db";
import { clientIp, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";

/** Polled by the customer's order page while their order is printing. */
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const limit = rateLimit(`print-progress:${clientIp(req)}`, 60, 60_000);
  if (!limit.ok) return apiError(429, "Too many requests.");
  const { token } = await ctx.params;
  if (!/^[\w-]{20,64}$/.test(token)) return apiError(404, "Not found.");
  const order = await db.order.findUnique({ where: { viewToken: token }, select: { id: true, status: true } });
  if (!order) return apiError(404, "Not found.");
  const progress = ["PAID", "QUEUED", "PRINTING"].includes(order.status) ? await orderPrintProgress(order.id) : null;
  return NextResponse.json({ status: order.status, progress }, { headers: { "Cache-Control": "no-store" } });
}
