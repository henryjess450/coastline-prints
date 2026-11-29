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

export const orderEmails = [readyForPickupEmail, shippedEmail, statusUpdateEmail];
