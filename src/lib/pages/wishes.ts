import "server-only";
import type { PrintPage } from "@/generated/prisma/client";
import { logError } from "@/lib/api";
import { smallPhoto } from "@/lib/bambu/job-photo";
import { db } from "@/lib/db";
import { getStorage } from "@/lib/storage";
import { fetchPublic } from "./fetch";
import { aboutLink } from "./links";
import { PageError } from "./prints";

/* Links someone saved on their print page to print another day. */

const MOST = 60;

export async function wishesOf(pageId: string) {
  const rows = await db.printWish.findMany({ where: { pageId }, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({ id: r.id, title: r.title, link: r.link, site: new URL(r.link).hostname.replace(/^www\./, ""), photo: !!r.photoKey }));
}

export async function addWish(page: PrintPage, raw: string, get = fetchPublic) {
  if ((await db.printWish.count({ where: { pageId: page.id } })) >= MOST) throw new PageError(`You have ${MOST} saved already. Remove one first.`);
  const about = await aboutLink(raw, get);
  if (await db.printWish.findUnique({ where: { pageId_link: { pageId: page.id, link: about.link } } })) throw new PageError("That one's already saved.");
  const wish = await db.printWish.create({ data: { pageId: page.id, link: about.link, title: about.title } });
  const photo = about.photo && (await smallPhoto(about.photo).catch(() => null));
  if (!photo) return;
  try {
    const photoKey = `wish-photos/${wish.id}.webp`;
    await getStorage().put(photoKey, new Uint8Array(photo));
    await db.printWish.updateMany({ where: { id: wish.id }, data: { photoKey } });
  } catch (err) {
    logError("wishes:photo", err);
  }
}

export async function removeWishes(where: { pageId: string; id?: string }) {
  const rows = await db.printWish.findMany({ where });
  await db.printWish.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  for (const r of rows) if (r.photoKey) await getStorage().delete(r.photoKey).catch(() => {});
}
