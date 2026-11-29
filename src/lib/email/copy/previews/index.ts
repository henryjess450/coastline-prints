import "server-only";
import type { EmailPreviews } from "./types";
import { orderPreviews } from "./orders";
import { orderMorePreviews } from "./orders-more";
import { lightlabPreviews } from "./lightlab";
import { customerPreviews } from "./customers";
import { printerPreviews } from "./printers";

/** Preview renderers for Admin > Emails, by email key. Each catalog email needs one. */
export const PREVIEWS: EmailPreviews = { ...orderPreviews, ...orderMorePreviews, ...lightlabPreviews, ...customerPreviews, ...printerPreviews };
