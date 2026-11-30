/**
 * Printer fleet. Add a printer by appending to `printers`.
 *
 * - buildVolume: usable bed size in mm (before the safety margin).
 * - materials: what this printer is allowed to run. PLA-CF needs a hardened
 *   nozzle. Add "PLA-CF" to the A1 Mini here if you fit one.
 * - speedFactor: relative throughput vs. the reference print-time model in
 *   pricing.ts (1.0 = reference, 1.2 = 20% faster).
 * - priority: lower is tried first when several printers can take a job.
 * - maxColors: how many filaments it can switch between in one print (1 = no
 *   multicolour unit). Both have a 4-colour unit.
 */
import type { MaterialId } from "./materials";

export type PrinterConfig = {
  id: string;
  name: string;
  shortName: string;
  buildVolume: { x: number; y: number; z: number };
  materials: MaterialId[];
  speedFactor: number;
  priority: number;
  maxColors: number;
  /**
   * Set from Admin > Printers (never here): while set, customers see it greyed
   * out and nothing new is routed or sent to it.
   */
  outOfService?: { reason: string; backOn: string | null } | null;
};

export const printers: PrinterConfig[] = [
  {
    id: "a1-mini",
    name: "Bambu Lab A1 Mini",
    shortName: "A1 Mini",
    buildVolume: { x: 180, y: 180, z: 180 },
    materials: ["PLA", "PETG"],
    speedFactor: 1.0,
    priority: 1,
    maxColors: 4,
  },
  {
    id: "centauri-carbon",
    name: "Elegoo Centauri Carbon",
    shortName: "Centauri Carbon",
    buildVolume: { x: 256, y: 256, z: 256 },
    materials: ["PLA", "PETG", "PLA-CF"],
    speedFactor: 1.2,
    priority: 2,
    maxColors: 4,
  },
];

/** Clearance kept free on every axis (mm), so a 180 mm bed accepts up to 175 mm. */
export const SAFETY_MARGIN_MM = 5;

/**
 * The receipt printer stays quiet overnight: a new order's ticket that comes
 * in between `from` and `until` (shop time, 24-hour clock) waits and prints
 * at `until`, e.g. an 11 pm order prints at 7 am. Reprints and coupon slips
 * you press print on yourself still print straight away.
 */
export const receiptQuietHours = {
  from: 22,
  until: 7,
};

/**
 * On-demand printing (Admin > Print now). When a paid order lands on
 * `printerId`, the site gets it ready (slices it if a slicer is set up, see
 * PRINTING.md), emails you to ask "print this?" and which AMS filament to use,
 * and only starts it once you say yes.
 *
 * - mustEndBy: a print may never still be running after this (shop time,
 *   24-hour "HH:MM"). A job that can't finish by then today waits for
 *   tomorrow's `earliestStart`; one too long to fit in a day isn't started.
 * - earliestStart: don't start anything before this on weekday mornings.
 * - weekendStart: the same for Saturday and Sunday.
 * - bufferMin: extra minutes added to the slicer's estimate (heating,
 *   levelling, the estimate running short).
 * - autoPrepare: get paid orders ready and ask you about them by itself.
 *   Off means it only prints what you send it from Admin > Print now.
 */
export const onDemand = {
  printerId: "a1-mini",
  mustEndBy: "21:15",
  earliestStart: "07:00",
  weekendStart: "08:00",
  bufferMin: 10,
  autoPrepare: true,
};
