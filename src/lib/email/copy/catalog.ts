import type { EmailDef, EmailGroup } from "./types";
import { orderEmails } from "./defs/orders";
import { orderMoreEmails } from "./defs/orders-more";
import { lightlabEmails } from "./defs/lightlab";
import { customerEmails } from "./defs/customers";
import { printerEmails } from "./defs/printers";

/** Every email the site sends. Add a group's list here when it gets editable wording. */
export const ALL_EMAILS: EmailDef[] = [...orderMoreEmails, ...orderEmails, ...lightlabEmails, ...customerEmails, ...printerEmails];

export const GROUP_ORDER: EmailGroup[] = ["Orders", "LightLab", "Payments", "Gift cards", "Accounts & rewards", "Marketing", "Printers"];

export function findEmail(key: string): EmailDef | undefined {
  return ALL_EMAILS.find((e) => e.key === key);
}
