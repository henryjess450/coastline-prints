import "server-only";
import { buildEmail } from "@/lib/email/build";
import type { EmailPreviews } from "./types";
import { sampleOrder } from "../samples";

export const orderPreviews: EmailPreviews = {
  "ready-for-pickup": (v) => buildEmail("ready-for-pickup", sampleOrder({ lightlab: v === "lightlab", booked: v !== "unbooked", status: "READY_FOR_PICKUP" })),
  shipped: (v) => buildEmail("shipped", sampleOrder({ ship: true, tracked: v !== "lettermail", status: "READY_FOR_PICKUP" })),
  "status-update": (v) => buildEmail("status-update", sampleOrder({ lightlab: v === "lightlab", status: "PRINTING" }), { note: "A note you typed when changing the status shows here." }),
  "on-print-bed": () => buildEmail("on-print-bed", sampleOrder({ status: "PRINTING" }), { hours: "about 3 h 20 min" }),
  "pickup-changed": () => buildEmail("pickup-changed", sampleOrder({ status: "PRINTING", booked: true }), { note: "Sorry for the shuffle, it's a busy week!" }),
  printed: () => buildEmail("printed", sampleOrder({ status: "POST_PROCESSING" })),
};
