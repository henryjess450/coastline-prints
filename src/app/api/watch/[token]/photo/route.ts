import { watchPhoto } from "@/lib/pages/watch";

export const runtime = "nodejs";

/** The newest camera photo of this print. 204 when there's nothing newer than ?after= yet. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const photo = await watchPhoto((await params).token);
  if (photo === undefined) return new Response(null, { status: 404 });
  if (!photo || String(photo.id) === new URL(req.url).searchParams.get("after")) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  return new Response(new Uint8Array(photo.jpg), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Photo": String(photo.id) } });
}
