import { onDemand, printers } from "@config/printers";
import { PrintNowPanel, type JobRow } from "@/components/admin/printing/PrintNowPanel";
import { requireAdmin } from "@/lib/admin/auth";
import { getPlateRef } from "@/lib/bambu/camera";
import { filamentByMonth } from "@/lib/bambu/filament-log";
import { ACTIVE, type JobFilament } from "@/lib/bambu/jobs";
import { queueForecast, waitingInLine } from "@/lib/bambu/queue";
import { bambuSettings, printerLive } from "@/lib/bambu/printer";
import { slicerReady } from "@/lib/bambu/slice";
import { durationLabel, whenLabel } from "@/lib/bambu/window";
import { getEffectiveConfig } from "@/lib/config/effective";
import { db } from "@/lib/db";
import { shopImageUrl } from "@/lib/shop/types";
import { openColourRequests } from "@/lib/pages/colours";
import { getPrinterService } from "@/lib/printers/service";

export const metadata = { title: "Print now" };

/** A LightLab product's first listing photo. */
const productPhoto = (images?: string) => {
  const key = images ? (JSON.parse(images) as string[])[0] : undefined;
  return key ? shopImageUrl(key) : null;
};
const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000);
export const dynamic = "force-dynamic";

/** Start prints on the A1 Mini, answer on-demand jobs, and switch machines in and out of service. */
export default async function PrintNowPage() {
  await requireAdmin();
  const printerId = onDemand.printerId;
  const [cfg, service, plate, jobs, waitingItems, filament, asked, line] = await Promise.all([
    getEffectiveConfig(),
    getPrinterService(),
    getPlateRef(printerId),
    db.machineJob.findMany({ where: { OR: [{ status: { in: ACTIVE } }, { updatedAt: { gte: daysAgo(3) } }] }, orderBy: { createdAt: "desc" }, take: 30 }),
    db.orderItem.findMany({
      where: { printerId, uploadId: { not: null }, order: { status: { in: ["PAID", "QUEUED"] }, archivedAt: null } },
      include: { order: { select: { orderNumber: true } } },
      orderBy: { order: { createdAt: "asc" } },
      take: 20,
    }),
    filamentByMonth(3),
    openColourRequests(),
    waitingInLine(printerId),
  ]);
  const colourOf = (material: string, colorId: string) => cfg.materials.find((m) => m.id === material)?.colors.find((c) => c.id === colorId)?.hex ?? "#888888";
  const items = await db.orderItem.findMany({ where: { id: { in: jobs.map((j) => j.orderItemId).filter((x): x is string => !!x) } }, include: { product: { select: { images: true } } } });
  const jobbed = new Set((await db.machineJob.findMany({ where: { orderItemId: { in: waitingItems.map((i) => i.id) }, status: { notIn: ["CANCELLED", "FAILED"] } }, select: { orderItemId: true } })).map((j) => j.orderItemId));

  const soon = line.length && !service[printerId] ? await queueForecast(printerId, await printerLive(printerId), line) : null;
  // Printing first, then what needs you, then the line in the order it goes.
  const place = (j: (typeof jobs)[number]) => (["PRINTING", "STARTING"].includes(j.status) ? -2 : j.status === "WAITING" ? line.findIndex((l) => l.id === j.id) : -1);
  jobs.sort((a, b) => place(a) - place(b));

  const rows: JobRow[] = jobs.map((j) => {
    const it = items.find((i) => i.id === j.orderItemId);
    return {
      id: j.id,
      title: j.title,
      photo: j.photoKey ? `/api/admin/printing/photo?job=${j.id}` : productPhoto(it?.product?.images),
      source: j.source,
      status: j.status,
      error: j.error,
      time: j.printSeconds ? durationLabel(j.printSeconds) : null,
      grams: j.grams,
      filaments: JSON.parse(j.filaments) as JobFilament[],
      want: it ? { type: it.material, color: colourOf(it.material, it.colorId), name: `${it.colorName} ${it.material}` } : null,
      anyTime: j.anyTime,
      startAfter: j.startAfter?.toISOString() ?? null,
      soon: soon?.has(j.id) ? { starts: whenLabel(soon.get(j.id)!.startsAt), done: whenLabel(soon.get(j.id)!.doneAt) } : null,
      amsMapping: j.amsMapping ? (JSON.parse(j.amsMapping) as number[]) : null,
      at: (j.startedAt ?? j.createdAt).toISOString(),
    };
  });

  return (
    <PrintNowPanel
      printerId={printerId}
      printerName={printers.find((p) => p.id === printerId)?.name ?? printerId}
      connected={!!bambuSettings(printerId)}
      slicer={slicerReady()}
      rules={{ mustEndBy: onDemand.mustEndBy, earliestStart: onDemand.earliestStart, weekendStart: onDemand.weekendStart, auto: onDemand.autoPrepare }}
      plate={plate ? { savedAt: plate.savedAt, area: plate.area, tolerance: plate.tolerance } : null}
      fleet={printers.map((p) => ({ id: p.id, name: p.name, out: service[p.id] ?? null }))}
      jobs={rows}
      filament={filament}
      asked={asked}
      palette={[
        ...cfg.materials.map((m) => ({ type: m.id as string, colors: m.colors.filter((c) => c.available).map((c) => ({ name: c.name, hex: c.hex })) })),
        ...["TPU", "ABS", "ASA"].filter((t) => !cfg.materials.some((m) => m.id === t)).map((type) => ({ type, colors: [] })),
      ]}
      unprepared={waitingItems.filter((i) => !jobbed.has(i.id)).map((i) => ({ id: i.id, label: `${i.order.orderNumber} ${i.fileName}${i.quantity > 1 ? ` ×${i.quantity}` : ""}` }))}
    />
  );
}
