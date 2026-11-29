import { defineEmail } from "../types";

/* Emails about the printers themselves (on-demand printing). */

export const printApprovalEmail = defineEmail({
  key: "print-approval",
  name: "Print this? (on-demand)",
  group: "Printers",
  to: "You",
  when: "When a paid order lands on the A1 Mini and is ready to print, so you can pick the AMS filament and say yes or no.",
  vars: {
    title: "The print, like CP-1234 dragon.stl",
    printer: "The printer's name",
    duration: "How long it takes, like 3 h 20 min",
    endsAt: "When it would finish if started now",
    startAt: "When it would start instead (when it can't finish tonight)",
    cutoff: "The time it must end by, like 9:15 pm",
    colour: "The colour the customer chose",
    error: "Why it couldn't be sliced",
  },
  variants: [
    { id: "now", label: "Can start now" },
    { id: "tomorrow", label: "Waits for morning" },
    { id: "needs-file", label: "Needs slicing" },
  ],
  fields: {
    subject: { label: "Subject", default: "Print {title} on the {printer}?" },
    subjectNeedsFile: { label: "Subject (needs slicing)", default: "Slice {title} for the {printer}" },
    heading: { label: "Heading", default: "Ready to print: {title}" },
    intro: { label: "Intro", default: "It takes about {duration}. If you start it now it finishes around {endsAt}, before {cutoff}.", long: true },
    introTomorrow: { label: "Intro (can't finish tonight)", default: "It takes about {duration}, so it can't finish before {cutoff} tonight. If you say yes, it starts at {startAt}.", long: true },
    pickLabel: { label: "Filament label", default: "Which filament? They ordered {colour}." },
    pickHint: { label: "Under the filament buttons", default: "Tap the spool to use. You'll get one more button to press, so nothing prints by accident.", long: true },
    noAms: { label: "When the printer is offline", default: "The printer didn't answer, so I can't see the AMS right now. Choose the filament when you open the link.", long: true },
    chooseButton: { label: "Choose button (multicolour)", default: "Choose filaments" },
    declineButton: { label: "Don't print button", default: "Don't print" },
    needsFileHeading: { label: "Heading (needs slicing)", default: "{title} needs slicing" },
    needsFile: { label: "Body (needs slicing)", default: "It couldn't be sliced here: {error}\n\nSlice it in Bambu Studio, then upload the .gcode.3mf on the Print now page.", long: true },
    needsFileButton: { label: "Button (needs slicing)", default: "Open Print now" },
  },
});

export const plateBlockedEmail = defineEmail({
  key: "plate-blocked",
  name: "Build plate isn't clear",
  group: "Printers",
  to: "You",
  when: "When a print you said yes to is ready to start, but the camera sees something on the A1 Mini's build plate. Sent once per print.",
  vars: { title: "The print waiting", printer: "The printer's name", reason: "What the camera saw" },
  fields: {
    subject: { label: "Subject", default: "Clear the {printer} plate so {title} can start" },
    heading: { label: "Heading", default: "The build plate isn't clear" },
    body: { label: "Body", default: "{title} is waiting to start on the {printer}, but it won't start on top of something. {reason}\n\nTake the last print off and it starts by itself within a minute (as long as it can still finish in time). If the plate really is empty, open Print now and tick \"the plate is clear\".", long: true },
    button: { label: "Button", default: "Open Print now" },
  },
});

export const printerEmails = [printApprovalEmail, plateBlockedEmail];
