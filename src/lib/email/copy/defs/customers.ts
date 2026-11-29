import { defineEmail } from "../types";

/* Gift cards, account and reward emails, marketing frames and the e-Transfer instructions. */

const giftVars = {
  buyerName: "Buyer's full name",
  buyerFirst: "Buyer's first name",
  buyerEmail: "Buyer's email",
  recipientName: "Recipient's full name",
  recipientFirst: "Recipient's first name",
  recipientEmail: "Recipient's email",
  amount: "What the card is worth, like $50.00",
  paid: "What the buyer paid",
  bonus: "Holiday bonus added, like $5.00",
  when: "The day it's emailed, like Saturday, December 12 (scheduled gifts only)",
};

export const giftRecipientEmail = defineEmail({
  key: "gift-recipient",
  name: "Gift card (to the recipient)",
  group: "Gift cards",
  to: "Gift card recipient",
  when: "At 9 am on the day the buyer chose, or straight away.",
  vars: { ...giftVars, worksOn: "Where gift cards work", redeemLink: "The redeem page address (becomes a link)" },
  variants: [
    { id: "coastline", label: "Gift card" },
    { id: "holiday", label: "Holiday gift" },
  ],
  fields: {
    subject: { label: "Subject", default: "{buyerFirst} sent you a {amount} Coastline Prints gift card" },
    subjectHoliday: { label: "Subject (holiday design)", default: "{buyerFirst} sent you a holiday gift" },
    preview: { label: "Inbox preview line", default: "{buyerFirst} sent you a {amount} gift card" },
    previewHoliday: { label: "Inbox preview line (holiday design)", default: "{buyerFirst} sent you a holiday gift. Open it!" },
    heading: { label: "Heading", default: "{recipientFirst}, {buyerFirst} sent you a gift card!" },
    headingHoliday: { label: "Heading (holiday design)", default: "{recipientFirst}, {buyerFirst} sent you a holiday gift!" },
    intro: { label: "Intro", default: "A {amount} Coastline Prints gift card, for {worksOn}.", long: true },
    openButton: { label: "Open button", default: "Open your gift" },
    openButtonHoliday: { label: "Open button (holiday design)", default: "Open your present" },
    detailsLabelHoliday: { label: "Card details label (holiday design)", default: "Your card details, for safekeeping" },
    howToLabel: { label: "How-to label", default: "How to use it" },
    howTo: {
      label: "How to use it",
      default: "Upload an STL file, pick something from the shop, or choose a LightLab lamp, and at checkout type the card number and PIN into the “Coupons or Gift Cards” box. Whatever you don't spend stays on the card for next time. It doesn't expire.",
      long: true,
    },
    tip: { label: "Save-it tip", default: "Tip: save it to your account at {redeemLink}. Then it's ready to tap at checkout, and it's locked to you, so nobody else can use it.", long: true, hint: "Keep {redeemLink} in to show the link." },
    button: { label: "Bottom button", default: "Start an order" },
  },
});

export const giftBuyerEmail = defineEmail({
  key: "gift-buyer",
  name: "Gift card receipt (to the buyer)",
  group: "Gift cards",
  to: "Gift card buyer",
  when: "Right after someone buys a gift card.",
  vars: { ...giftVars, card: "How they paid, like VISA •••• 4242" },
  variants: [
    { id: "scheduled", label: "Scheduled" },
    { id: "now", label: "Sent now" },
    { id: "bonus", label: "With holiday bonus" },
  ],
  fields: {
    subject: { label: "Subject (scheduled)", default: "Your gift card for {recipientName} is scheduled for {when}" },
    subjectNow: { label: "Subject (sent now)", default: "Your gift card for {recipientName} is on its way" },
    preview: { label: "Inbox preview line (scheduled)", default: "Your gift for {recipientName} is scheduled for {when}" },
    previewNow: { label: "Inbox preview line (sent now)", default: "Your gift for {recipientName} is on its way" },
    heading: { label: "Heading (scheduled)", default: "Thanks, {buyerFirst}! Your gift is all set." },
    headingNow: { label: "Heading (sent now)", default: "Thanks, {buyerFirst}! Your gift is on its way." },
    intro: { label: "Intro (scheduled)", default: "We'll email the {amount} gift card to {recipientName} ({recipientEmail}) at 9 am Pacific on {when}.", long: true },
    introNow: { label: "Intro (sent now)", default: "We've emailed the {amount} gift card to {recipientName} ({recipientEmail}).", long: true },
    receiptLabel: { label: "Receipt label", default: "Receipt" },
    receiptLine: { label: "Receipt line", default: "Gift card · {paid} CAD" },
    bonusLine: { label: "Bonus line", default: "Plus a {bonus} bonus, so the card is worth {amount}" },
    paidWith: { label: "Paid with", default: "Paid with {card}" },
    squareReceipt: { label: "Square receipt link", default: "View your Square receipt" },
    copyLabel: { label: "Card copy label", default: "A copy of the card" },
    copyNote: { label: "Card copy note", default: "Just in case the email goes astray, here are the details. Please keep them private.", long: true },
  },
});

export const giftOwnerEmail = defineEmail({
  key: "gift-owner",
  name: "Gift card sold",
  group: "Gift cards",
  to: "You",
  when: "Right after someone buys a gift card.",
  vars: { ...giftVars, number: "The card number" },
  variants: [
    { id: "scheduled", label: "Scheduled" },
    { id: "now", label: "Sent now" },
    { id: "bonus", label: "With holiday bonus" },
  ],
  fields: {
    subject: { label: "Subject", default: "Gift card sold: {paid} from {buyerName}" },
    heading: { label: "Heading", default: "Gift card sold: {paid}" },
    bonus: { label: "Bonus line", default: "Includes a {bonus} bonus: the card is worth {amount}." },
    body: { label: "Body (scheduled)", default: "From {buyerName} ({buyerEmail}) to {recipientName} ({recipientEmail}). Emails to the recipient on {when} at 9 am.", long: true },
    bodyNow: { label: "Body (sent now)", default: "From {buyerName} ({buyerEmail}) to {recipientName} ({recipientEmail}). Emailed to the recipient now.", long: true },
    footer: { label: "Small print", default: "Card {number} · it's listed under Codes in the admin dashboard." },
  },
});

export const firstOrderCouponEmail = defineEmail({
  key: "first-order-coupon",
  name: "First-order thank-you coupon",
  group: "Accounts & rewards",
  to: "Customer",
  when: "After a customer's first order is picked up.",
  vars: { firstName: "Their first name", amount: "Coupon value, like $5.00", useBy: "Last day to use it", redeemLink: "The redeem page address (becomes a link)" },
  variants: [
    { id: "unsaved", label: "No account" },
    { id: "saved", label: "Saved to account" },
  ],
  fields: {
    subject: { label: "Subject", default: "Thanks for your first order! Here's {amount} off your next one" },
    heading: { label: "Heading", default: "Thanks for your first order, {firstName}!" },
    intro: { label: "Intro", default: "We hope you love your print. Here's {amount} off your next order, as a thank-you.", long: true },
    useByLine: { label: "Use-by line", default: "One-time use · Use by {useBy}" },
    howToLabel: { label: "How-to label", default: "How to use it" },
    saved: { label: "How to use it (has an account)", default: "It's already saved to your Coastline Prints account. Sign in before checkout and tap it to use it.", long: true },
    unsaved: {
      label: "How to use it (no account)",
      default: "Type the number into the “Coupons or Gift Cards” box at checkout. Or save it to your account at {redeemLink} so it's ready to tap when you order.",
      long: true,
      hint: "Keep {redeemLink} in to show the link.",
    },
    button: { label: "Button", default: "Start your next order" },
  },
});

export const loginCodeEmail = defineEmail({
  key: "login-code",
  name: "Sign-in code",
  group: "Accounts & rewards",
  to: "Customer",
  when: "When someone signs in, or moves their account to a new email.",
  vars: { code: "The 6-digit code", minutes: "How long it works" },
  variants: [
    { id: "signin", label: "Signing in" },
    { id: "change", label: "New email" },
  ],
  fields: {
    subject: { label: "Subject (signing in)", default: "Your Coastline Prints sign-in code: {code}" },
    subjectChange: { label: "Subject (new email)", default: "Confirm your new email: {code}" },
    preview: { label: "Inbox preview line (signing in)", default: "Your Coastline Prints sign-in code is {code}" },
    previewChange: { label: "Inbox preview line (new email)", default: "Confirm your new email with {code}" },
    heading: { label: "Heading (signing in)", default: "Your sign-in code" },
    headingChange: { label: "Heading (new email)", default: "Confirm your new email" },
    intro: { label: "Intro (signing in)", default: "Type this code on the Coastline Prints site to sign in.", long: true },
    introChange: { label: "Intro (new email)", default: "Type this code in your account settings to move your account to this email.", long: true },
    expiry: { label: "Under the code", default: "It works for {minutes} minutes. Never share it with anyone.", long: true },
    footer: { label: "Footer (signing in)", default: "You're getting this because someone asked to sign in with this email. If it wasn't you, you can ignore it.", long: true },
    footerChange: { label: "Footer (new email)", default: "You're getting this because someone asked to move their Coastline Prints account to this email. If it wasn't you, you can ignore it.", long: true },
  },
});

export const accountInviteEmail = defineEmail({
  key: "account-invite",
  name: "Account invite",
  group: "Accounts & rewards",
  to: "Customer",
  when: "When you set up an account for someone on Admin > Customers.",
  vars: { firstName: "Their first name", signInLink: "The sign-in page address" },
  fields: {
    subject: { label: "Subject", default: "Your Coastline Prints account is ready" },
    heading: { label: "Heading", default: "Hi {firstName}, your account is ready" },
    headingNoName: { label: "Heading (no name on file)", default: "Your account is ready" },
    body: { label: "Body", default: "Coastline Prints set up an account for you. Sign in with this email (we send a code, no password) to see your orders, collect reward points, and save gift cards and coupons.", long: true },
    button: { label: "Button", default: "Sign in" },
    orGoTo: { label: "Under the button", default: "Or go to {signInLink}" },
    footer: { label: "Footer", default: "You're getting this because Coastline Prints set up an account with this email. If that's not right, you can ignore it.", long: true },
  },
});

export const broadcastEmail = defineEmail({
  key: "broadcast",
  name: "News and offers (the frame)",
  group: "Marketing",
  to: "Customers who haven't unsubscribed",
  when: "When you send news or a coupon campaign from Admin > Promote. You type each one's subject, heading and body there; this is the wording around it.",
  vars: { subject: "The subject you typed for that broadcast" },
  fields: {
    subject: { label: "Subject", default: "{subject}", hint: "Normally just {subject}, the one you type on Promote." },
    codeLabel: { label: "Code box label", default: "Your code" },
    button: { label: "Button (when you left it blank)", default: "Take a look" },
    footer: { label: "Footer", default: "You're getting this because you have a Coastline Prints account." },
    unsubscribe: { label: "Unsubscribe link", default: "Unsubscribe from news and offers" },
    footerAfter: { label: "After the unsubscribe link", default: "Order emails still come." },
  },
});

export const reviewRequestEmail = defineEmail({
  key: "review-request",
  name: "Review request",
  group: "Marketing",
  to: "Customer",
  when: "A day after a customer's first pickup or delivery (once per customer, never for LightLab).",
  vars: { firstName: "Their first name", orderNumber: "Order number", problemDays: "Days they have to report a problem" },
  variants: [
    { id: "pickup", label: "Picked up" },
    { id: "ship", label: "Shipped" },
  ],
  fields: {
    subject: { label: "Subject", default: "How did your print turn out?" },
    heading: { label: "Heading", default: "How did your print turn out, {firstName}?" },
    body: {
      label: "Body (picked up)",
      default: "Thanks for picking up order {orderNumber}. If you have a minute, a quick Google review helps a small Victoria shop more than anything else. It's how other people nearby find us.",
      long: true,
    },
    bodyShipped: {
      label: "Body (shipped)",
      default: "Thanks for ordering order {orderNumber}. If you have a minute, a quick Google review helps a small Victoria shop more than anything else. It's how other people nearby find us.",
      long: true,
    },
    button: { label: "Button", default: "Leave a Google review" },
    problem: { label: "Closing", default: "Something not right with your print? Just reply to this email within {problemDays} days and we'll sort it out.", long: true },
  },
});

export const etransferInstructionsEmail = defineEmail({
  key: "etransfer-instructions",
  name: "e-Transfer instructions",
  group: "Payments",
  to: "Customer",
  when: "Right after someone checks out with e-Transfer.",
  vars: { firstName: "Their first name", amount: "Amount, like $24.50", amountNumber: "Amount without the $, like 24.50", code: "Their payment code, like PAY-AB12C", deadline: "Time to send it by, like 3:45 pm" },
  fields: {
    subject: { label: "Subject", default: "Send {amountNumber} by e-Transfer to finish order {code}" },
    preview: { label: "Inbox preview line", default: "Send {amount} by e-Transfer with code {code}" },
    heading: { label: "Heading", default: "Almost done, {firstName}!" },
    intro: { label: "Intro", default: "Your order is saved. Send the e-Transfer below and it's confirmed as soon as the money lands, usually within a minute or two.", long: true },
    boxLabel: { label: "Box label", default: "Send an Interac e-Transfer" },
    toLabel: { label: "\"To\" label", default: "To" },
    amountLabel: { label: "\"Amount\" label", default: "Amount" },
    messageLabel: { label: "\"Message\" label", default: "Message (important)" },
    deadlineLine: { label: "Deadline", default: "Please send it by {deadline} (Pacific time). After that the order is cancelled.", long: true },
    button: { label: "Button", default: "Check payment status" },
  },
});

export const customerEmails = [
  giftRecipientEmail,
  giftBuyerEmail,
  giftOwnerEmail,
  firstOrderCouponEmail,
  loginCodeEmail,
  accountInviteEmail,
  broadcastEmail,
  reviewRequestEmail,
  etransferInstructionsEmail,
];
