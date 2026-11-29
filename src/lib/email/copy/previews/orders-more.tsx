import "server-only";
import { buildEmail } from "@/lib/email/build";
import type { EmailPreviews } from "./types";
import { sampleOrder } from "../samples";

/** A made-up sign-in link: register orders get a button that signs them in. */
const fakeSignIn = (base: string) => `${base.replace(/\/orders\/.*/, "")}/account`;

export const orderMorePreviews: EmailPreviews = {
  "customer-receipt": (v) => {
    const d = sampleOrder({ ship: v === "ship" || v === "lettermail", tracked: v !== "lettermail", booked: v !== "unbooked" });
    return buildEmail("customer-receipt", d, { signInUrl: v === "register" ? fakeSignIn(d.links.confirmation) : undefined });
  },
  "lightlab-order-confirmed": (v) => {
    const d = sampleOrder({ lightlab: true, ship: v === "ship" });
    return buildEmail("customer-receipt", d, { signInUrl: v === "made" ? fakeSignIn(d.links.confirmation) : undefined });
  },
  "lightlab-stand-receipt": (v) => {
    const d = sampleOrder({ lightlab: true, inPerson: true, status: "PICKED_UP" });
    return buildEmail("customer-receipt", d, { signInUrl: v === "account" ? fakeSignIn(d.links.confirmation) : undefined });
  },
  "owner-new-order": (v) => buildEmail("owner-new-order", sampleOrder({ ship: v === "ship" })),
};
