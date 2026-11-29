import type { OutgoingEmail } from "@/lib/email/transport";

/** Renders one email with made-up data. `variant` is one of the def's variant ids (or undefined for the first). */
export type EmailPreviews = Record<string, (variant: string | undefined) => Promise<OutgoingEmail>>;
