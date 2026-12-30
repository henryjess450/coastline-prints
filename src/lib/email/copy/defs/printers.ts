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

export const printProblemEmail = defineEmail({
  key: "print-problem",
  name: "Print problem",
  group: "Printers",
  to: "You",
  when: "When a print the site started fails, the printer reports an error, it stops making progress for 30 minutes, or the printer can't be reached for 15 minutes mid-print. Sent once per print for each kind of problem.",
  vars: { title: "The print", printer: "The printer's name", detail: "What the printer said, or how long it's been stuck", percent: "How far it got, like 43%" },
  variants: [
    { id: "failed", label: "Failed" },
    { id: "error", label: "Printer error" },
    { id: "stuck", label: "Stuck" },
    { id: "offline", label: "Can't reach the printer" },
  ],
  fields: {
    subject: { label: "Subject (failed)", default: "{title} failed on the {printer}" },
    heading: { label: "Heading (failed)", default: "The print failed" },
    body: { label: "Body (failed)", default: "{title} stopped at {percent} on the {printer}. {detail}\n\nClear the plate and check the nozzle, then start it again from Print now.", long: true },
    subjectError: { label: "Subject (printer error)", default: "The {printer} needs you: {title}" },
    headingError: { label: "Heading (printer error)", default: "The printer reported a problem" },
    bodyError: { label: "Body (printer error)", default: "{title} is at {percent} and the {printer} says: {detail}\n\nIt's usually paused waiting for you. Fix it on the printer, then press Resume on Print now or on the printer.", long: true },
    subjectStuck: { label: "Subject (stuck)", default: "{title} looks stuck on the {printer}" },
    headingStuck: { label: "Heading (stuck)", default: "No progress for a while" },
    bodyStuck: { label: "Body (stuck)", default: "{title} has been at {percent} for {detail}. It might be clogged, tangled or waiting on something. Have a look at the camera on Print now.", long: true },
    subjectOffline: { label: "Subject (can't reach it)", default: "Can't reach the {printer} during {title}" },
    headingOffline: { label: "Heading (can't reach it)", default: "The printer went quiet" },
    bodyOffline: { label: "Body (can't reach it)", default: "The site hasn't heard from the {printer} for {detail} while {title} was printing (last seen at {percent}). It may still be printing fine; check the printer and its Wi-Fi.", long: true },
    button: { label: "Button", default: "Open Print now" },
  },
});

export const printWatchEmail = defineEmail({
  key: "print-watch",
  name: "Print status page",
  group: "Printers",
  to: "Whoever the print page is for",
  when: "When they press \"Email me with a status page\" on their print page. Goes to the address in Admin > Print pages, once per print.",
  vars: { name: "Who the page is for", title: "The print" },
  fields: {
    subject: { label: "Subject", default: "Watch {title} print" },
    heading: { label: "Heading", default: "Hi {name}, here's your print" },
    body: { label: "Body", default: "See {title} on the print bed, how far along it is and when it should be done. The link is just for this print.", long: true },
    button: { label: "Button", default: "Watch it print" },
  },
});

export const printStartedEmail = defineEmail({
  key: "print-started",
  name: "Queued print started",
  group: "Printers",
  to: "Whoever the print page is for",
  when: "When a print from their print page starts after waiting in the queue (for the morning, the printer or a clear plate). Goes to the address in Admin > Print pages, once per print.",
  vars: { name: "Who the page is for", title: "The print" },
  fields: {
    subject: { label: "Subject", default: "{title} just started printing" },
    heading: { label: "Heading", default: "It's your turn, {name}!" },
    body: { label: "Body", default: "{title} just started printing. Watch it on the print bed, and see how far along it is and when it should be done.", long: true },
    button: { label: "Button", default: "Watch it print" },
  },
});

export const colourInEmail = defineEmail({
  key: "colour-in",
  name: "Their colour is in",
  group: "Printers",
  to: "Whoever the print page is for",
  when: "When a colour they asked for is set on a spool in the AMS, or you press \"It's in the AMS\" on Print now. Goes to the address in Admin > Print pages, once per request.",
  vars: { name: "Who the page is for", colour: "The colour" },
  fields: {
    subject: { label: "Subject", default: "{colour} is in the printer" },
    heading: { label: "Heading", default: "Your colour is in, {name}!" },
    body: { label: "Body", default: "You asked for {colour}, and it's loaded and ready to print with. Pick it on your print page.", long: true },
    button: { label: "Button", default: "Print something" },
  },
});

export const printFinishedEmail = defineEmail({
  key: "print-finished",
  name: "Print finished",
  group: "Printers",
  to: "Whoever the print page is for",
  when: "When a print from their print page finishes, with a photo from the printer's camera. Goes to the address in Admin > Print pages, once per print.",
  vars: { name: "Who the page is for", title: "The print" },
  fields: {
    subject: { label: "Subject", default: "{title} is done!" },
    heading: { label: "Heading", default: "It's done, {name}!" },
    body: { label: "Body", default: "{title} just finished printing.", long: true },
    button: { label: "Button", default: "Print something else" },
  },
});

export const printerEmails = [printApprovalEmail, plateBlockedEmail, printProblemEmail, printWatchEmail, printStartedEmail, printFinishedEmail, colourInEmail];
