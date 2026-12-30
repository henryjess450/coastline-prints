import { defineEmail } from "../types";

/* Order emails (src/lib/email/build.tsx). Coastline and LightLab orders share these unless noted. */

const orderVars = {
  firstName: "Their first name",
  name: "Their full name",
  orderNumber: "Order number, like CP-1234-ABCD",
};

export const readyForPickupEmail = defineEmail({
  key: "ready-for-pickup",
  name: "Ready for pickup",
  group: "Orders",
  to: "Customer",
  when: "When you move a pickup order to Ready.",
  vars: { ...orderVars, pickupDays: "How many days they have to collect it" },
  variants: [
    { id: "booked", label: "Time booked" },
    { id: "unbooked", label: "No time booked" },
    { id: "lightlab", label: "LightLab order" },
  ],
  fields: {
    subject: { label: "Subject", default: "Your order {orderNumber} is ready for pickup" },
    heading: { label: "Heading", default: "Good news, {firstName}. Your order is ready!" },
    intro: { label: "Intro (prints)", default: "Order {orderNumber} is printed, cleaned up and waiting for you.", long: true },
    introLightLab: { label: "Intro (LightLab lamps)", default: "Order {orderNumber} is packed and waiting for you.", long: true },
    booked: { label: "When they booked a time", default: "See you then! If that time no longer works, reply to this email and we'll find another one. Please bring your order number.", long: true },
    notBooked: { label: "When no time is booked", default: "Reply to this email to arrange a pickup time. Please bring your order number.", long: true },
    market: { label: "Picking up at a market", default: "We'll bring it to the LightLab stand at the market. See you there! Please bring your order number.", long: true },
    collectBy: { label: "Small print", default: "Please collect your order within {pickupDays} days. Orders left longer than that may be recycled.", long: true },
    button: { label: "Button", default: "View order status" },
  },
});

export const shippedEmail = defineEmail({
  key: "shipped",
  name: "Shipped",
  group: "Orders",
  to: "Customer",
  when: "When you move a shipping order to Shipped.",
  vars: { ...orderVars, tracking: "Tracking number (blank for Lettermail)" },
  variants: [
    { id: "tracked", label: "Tracked" },
    { id: "lettermail", label: "Lettermail" },
  ],
  fields: {
    subject: { label: "Subject", default: "Your order {orderNumber} has shipped" },
    heading: { label: "Heading", default: "Good news, {firstName}. Your order has shipped!" },
    intro: { label: "Intro", default: "Order {orderNumber} is packed and on its way with Canada Post.", long: true },
    untracked: { label: "Lettermail (no tracking)", default: "It's in a padded bubble mailer sent by Lettermail, so there's no tracking number. It usually arrives within a few business days.", long: true },
    buttonTracked: { label: "Button (tracked)", default: "Track your package" },
    buttonUntracked: { label: "Button (no tracking)", default: "View order status" },
    closing: { label: "Closing", default: "If something arrives damaged, reply to this email with a photo and we'll sort it out.", long: true },
  },
});

export const statusUpdateEmail = defineEmail({
  key: "status-update",
  name: "Order update",
  group: "Orders",
  to: "Customer",
  when: "When you change an order's status and tick \"Email the customer\" (any status without its own email).",
  vars: { ...orderVars, status: "The new status, like Printing", statusMessage: "The standard line for that status" },
  variants: [
    { id: "coastline", label: "Coastline order" },
    { id: "lightlab", label: "LightLab order" },
  ],
  fields: {
    subject: { label: "Subject", default: "Order {orderNumber}: {status}" },
    heading: { label: "Heading", default: "Order update: {status}" },
    body: { label: "Body", default: "Order {orderNumber}. {statusMessage}", long: true },
    button: { label: "Button", default: "View order status" },
  },
});

export const onPrintBedEmail = defineEmail({
  key: "on-print-bed",
  name: "On the print bed",
  group: "Orders",
  to: "Customer",
  when: "Once per order, when the first print for it starts on a connected printer. Skipped for prints under 45 minutes that didn't have to wait in the queue (they get only the \"printed\" email).",
  vars: { ...orderVars, hours: "Roughly how long it takes, like \"about 3 h 20 min\"" },
  fields: {
    subject: { label: "Subject", default: "Your order {orderNumber} is on the print bed!" },
    heading: { label: "Heading", default: "Your order is on the print bed, {firstName}!" },
    body: { label: "Body", default: "Order {orderNumber} just started printing. It takes {hours}. We'll email you once more when it's printed.", long: true },
    button: { label: "Button", default: "View order status" },
  },
});

export const printedEmail = defineEmail({
  key: "printed",
  name: "Printed",
  group: "Orders",
  to: "Customer",
  when: "Once per order, when every print in it has finished on a connected printer. Emails that would land between 9 pm and 8 am wait for the morning.",
  vars: orderVars,
  fields: {
    subject: { label: "Subject", default: "Your order {orderNumber} has been printed!" },
    heading: { label: "Heading", default: "Your order has been successfully printed!" },
    body: { label: "Body", default: "Order {orderNumber} came off the printer looking good. Next we clean it up, and you'll hear from us when it's ready.", long: true },
    button: { label: "Button", default: "View order status" },
  },
});

export const pickupChangedEmail = defineEmail({
  key: "pickup-changed",
  name: "Pickup time changed",
  group: "Orders",
  to: "Customer",
  when: "When you change a pickup order's date or time on its order page and leave \"Email the customer\" ticked.",
  vars: { ...orderVars, pickup: "The new pickup day and time, like Saturday, December 6, 4 to 5 pm" },
  fields: {
    subject: { label: "Subject", default: "New pickup time for order {orderNumber}" },
    heading: { label: "Heading", default: "Your pickup time has changed" },
    body: { label: "Body", default: "Hi {firstName}, we've moved the pickup for order {orderNumber} to {pickup}. If that doesn't work for you, reply to this email and we'll find another time.", long: true },
    button: { label: "Button", default: "View order status" },
  },
});

export const orderEmails = [readyForPickupEmail, shippedEmail, statusUpdateEmail, onPrintBedEmail, printedEmail, pickupChangedEmail];
