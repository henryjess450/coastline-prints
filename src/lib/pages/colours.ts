import "server-only";
import type { PrintPage } from "@/generated/prisma/client";
import { getEffectiveConfig } from "@/lib/config/effective";
import { db } from "@/lib/db";
import { pushOwner } from "@/lib/notify/push";
import { PageError } from "./prints";

/*
 * "Can you put this colour in the AMS?" Someone asks on their print page, you
 * get a notification, and you answer on Admin > Print now.
 */

const MOST = 3;
const DAY = 86_400_000;

/** The shop's colours this printer can use that aren't in the AMS now. */
export async function askableColours(loaded: { name: string; material: string | null }[]) {
  const cfg = await getEffectiveConfig();
  return cfg.materials
    .filter((m) => m.id === "PLA" || m.id === "PETG")
    .flatMap((m) => m.colors.filter((c) => c.available && !loaded.some((s) => s.material === m.id && s.name === c.name)).map((c) => ({ id: `${m.id}:${c.id}`, name: c.name.includes(m.id) ? c.name : `${c.name} ${m.id}`, hex: c.hex })));
}

/** What this person asked for: anything unanswered, and answers from the last few days. */
export async function askedColours(pageId: string) {
  const rows = await db.colourRequest.findMany({ where: { pageId, OR: [{ status: "OPEN" }, { status: { in: ["DONE", "NO"] }, updatedAt: { gte: new Date(Date.now() - 3 * DAY) } }] }, orderBy: { createdAt: "desc" }, take: 6 });
  return rows.map((r) => ({ id: r.id, name: r.name, hex: r.hex, status: r.status as "OPEN" | "DONE" | "NO" }));
}

/** `colour` is one of askableColours; `other` is typed in. */
export async function askColour(page: PrintPage, ask: { colour?: string; other?: string }) {
  const known = ask.colour ? (await askableColours([])).find((c) => c.id === ask.colour) : undefined;
  if (ask.colour && !known) throw new PageError("That colour isn't on the list any more. Pick another.");
  const name = known?.name ?? (ask.other ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (!name) throw new PageError("Which colour would you like?");
  const open = await db.colourRequest.findMany({ where: { pageId: page.id, status: "OPEN" } });
  if (open.some((r) => r.name.toLowerCase() === name.toLowerCase())) throw new PageError(`You've already asked for ${name}.`);
  if (open.length >= MOST) throw new PageError(`You have ${MOST} colours asked for already. Take one back to ask for another.`);
  // Taking requests back and asking again mustn't buzz your phone all day.
  if ((await db.colourRequest.count({ where: { pageId: page.id, createdAt: { gte: new Date(Date.now() - DAY) } } })) >= 10) throw new PageError("That's a lot of colours for one day. Try again tomorrow.");
  const made = await db.colourRequest.create({ data: { pageId: page.id, name, hex: known?.hex ?? null } });
  await pushOwner({ title: `${page.name} would like a colour`, body: `${name} in the AMS`, url: "/admin/print-now" }, `colour:${made.id}`);
}

export const takeBackColour = (pageId: string, id: string) => db.colourRequest.updateMany({ where: { id, pageId, status: "OPEN" }, data: { status: "GONE" } });

/** Unanswered requests, oldest first, for Admin > Print now. */
export async function openColourRequests() {
  const rows = await db.colourRequest.findMany({ where: { status: "OPEN" }, orderBy: { createdAt: "asc" } });
  const pages = await db.printPage.findMany({ where: { id: { in: rows.map((r) => r.pageId) } }, select: { id: true, name: true } });
  return rows.map((r) => ({ id: r.id, who: pages.find((p) => p.id === r.pageId)?.name ?? "Someone", name: r.name, hex: r.hex }));
}
