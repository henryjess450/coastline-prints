import { defineEmail } from "../types";

/* LightLab emails: stock alerts and restocks (src/lib/shop/emails.tsx), stand holds (src/lib/shop/hold-emails.tsx), lamp commissions (src/lib/commissions/emails.tsx). */

export const stockAlertEmail = defineEmail({
  key: "lightlab-stock-alert",
  name: "Stock running low",
  group: "LightLab",
  to: "You",
  when: "When a shop product (or one of its options) gets low or sells out.",
  vars: { product: "Product name, with the option in brackets", left: "How many are left", waiting: "How many people asked to hear when it's back", shop: "LightLab or Shop" },
  variants: [
    { id: "low", label: "Running low" },
    { id: "soldout", label: "Sold out" },
  ],
  fields: {
    subject: { label: "Subject (sold out)", default: "{product} just sold out", hint: "Also the heading." },
    subjectLow: { label: "Subject (running low)", default: "{product}: only {left} left", hint: "Also the heading." },
    soldOut: { label: "Body (sold out)", default: "It's showing as sold out on the shop now. When you restock, people who asked to be told get an email straight away.", long: true },
    low: { label: "Body (running low)", default: "It's still on sale. You get another email if it sells out.", long: true },
    waitingOne: { label: "One person waiting", default: "1 person is already waiting to hear when it's back." },
    waitingMany: { label: "Several people waiting", default: "{waiting} people are already waiting to hear when it's back." },
    button: { label: "Button", default: "Update stock" },
    footer: { label: "Footer", default: "{shop} stock alert. Not sent to customers." },
  },
});

export const backInStockEmail = defineEmail({
  key: "lightlab-back-in-stock",
  name: "Back in stock",
  group: "LightLab",
  to: "Shopper who asked to be told",
  when: "When a product someone asked about is back in stock, or a drop they waited for goes live.",
  vars: { product: "Product name, with the option in brackets", price: "Its price", editionSize: "How many will ever be made (limited runs)", lightlab: "LightLab's name" },
  variants: [
    { id: "back", label: "Back in stock" },
    { id: "drop", label: "New drop" },
    { id: "limited", label: "Limited run drop" },
  ],
  fields: {
    subject: { label: "Subject (back)", default: "{product} is back at LightLab" },
    subjectDrop: { label: "Subject (drop)", default: "{product} just dropped at LightLab" },
    preview: { label: "Inbox preview (back)", default: "{product} is back in stock. {price}" },
    previewDrop: { label: "Inbox preview (drop)", default: "{product} is out now. {price}" },
    heading: { label: "Heading (back)", default: "It's back: {product}" },
    headingDrop: { label: "Heading (drop)", default: "It's out: {product}" },
    body: { label: "Body (back)", default: "You asked us to let you know, so here it is: it's in stock now.", long: true },
    bodyDrop: { label: "Body (drop)", default: "You asked us to let you know when it dropped, so here it is: it's on sale now.", long: true },
    limitedRun: { label: "Limited run line", default: "Only {editionSize} will ever be made, each one numbered.", hint: "Added after the drop body when it's a numbered run." },
    button: { label: "Button", default: "Get yours" },
    footer: { label: "Footer (back)", default: "You asked {lightlab} to tell you when this was back. This is the only email you'll get about it." },
    footerDrop: { label: "Footer (drop)", default: "You asked {lightlab} to tell you when this was out. This is the only email you'll get about it." },
  },
});

const holdVars = {
  firstName: "Their first name",
  name: "Their full name",
  what: "What they held, like 2 × Fun-gi",
  item: "The product, without the quantity",
  market: "Market name",
  window: "Their pickup window, like 11 am to 11:30 am",
};

export const holdCustomerEmail = defineEmail({
  key: "stand-hold-customer",
  name: "Stand hold: it's held",
  group: "LightLab",
  to: "Customer",
  when: "When someone holds a lamp to pick up at a market stand.",
  vars: { ...holdVars, place: "Where the market is, with a leading comma (blank if not set)", until: "When the hold ends", lightlab: "LightLab's name" },
  fields: {
    subject: { label: "Subject", default: "Held for you: {item} at {market}" },
    preview: { label: "Inbox preview", default: "Come by {window}. Pay at the stand." },
    heading: { label: "Heading", default: "It's held for you, {firstName}!" },
    where: { label: "What and where", default: "{what}, at the LightLab stand at {market}{place}.", long: true },
    pay: { label: "Paying", default: "Pay at the stand by card, cash or e-Transfer. We'll hold it until {until}; after that it goes back up for grabs.", long: true },
    button: { label: "Directions button", default: "Directions" },
    letGoBefore: { label: "Can't make it (before the link)", default: "Can't make it?" },
    letGoLink: { label: "Can't make it (link)", default: "Let it go" },
    letGoAfter: { label: "Can't make it (after the link)", default: "so someone else can have it." },
    footer: { label: "Footer", default: "{lightlab}. You held a lamp at our market stand." },
  },
});

export const holdOwnerEmail = defineEmail({
  key: "stand-hold-owner",
  name: "Stand hold: heads-up",
  group: "LightLab",
  to: "You",
  when: "When someone holds a lamp at a market stand.",
  vars: holdVars,
  fields: {
    subject: { label: "Subject", default: "Hold: {what} for {name}, {window}" },
    heading: { label: "Heading", default: "Set one aside" },
    body: { label: "Body", default: "{name} is holding {what} at {market} and will come by {window}. They pay at the stand.", long: true },
    button: { label: "Button", default: "See today's holds" },
    footer: { label: "Footer", default: "LightLab stand hold. Not sent to customers." },
  },
});

const commissionVars = { firstName: "Their first name", name: "Their full name", lightlab: "LightLab's name" };
const commissionFooter = { label: "Footer", default: "{lightlab} commissions." };

export const commissionReceivedEmail = defineEmail({
  key: "commission-received",
  name: "Lamp commission: we got it",
  group: "LightLab",
  to: "Customer",
  when: "When someone sends a \"Make me a lamp\" request.",
  vars: commissionVars,
  fields: {
    subject: { label: "Subject", default: "We got your lamp idea" },
    heading: { label: "Heading", default: "Thanks, {firstName}! We got your lamp idea." },
    body: { label: "Body", default: "We'll look it over and send you a price, usually within a couple of days. Nothing to pay until you say yes to the quote.", long: true },
    button: { label: "Button", default: "Follow your request" },
    footer: commissionFooter,
  },
});

export const commissionNewEmail = defineEmail({
  key: "commission-new",
  name: "Lamp commission: new request",
  group: "LightLab",
  to: "You",
  when: "When someone sends a \"Make me a lamp\" request.",
  vars: { ...commissionVars, shade: "Their shade choice (or the no-shade wording)", when: "The date line below", neededBy: "The date they hope to have it by", photos: "How many photos they sent" },
  variants: [
    { id: "date", label: "Date given" },
    { id: "nodate", label: "No date" },
  ],
  fields: {
    subject: { label: "Subject", default: "New lamp commission from {name}" },
    heading: { label: "Heading", default: "New lamp commission" },
    details: { label: "Details line", default: "Shade: {shade}. {when} {photos} photo(s).", long: true },
    noShade: { label: "No shade picked", default: "help me choose" },
    wantedBy: { label: "Date given", default: "Hoping for it by {neededBy}." },
    noDate: { label: "No date given", default: "No date given." },
    button: { label: "Button", default: "Quote it" },
    footer: commissionFooter,
  },
});

export const commissionQuoteEmail = defineEmail({
  key: "commission-quote",
  name: "Lamp commission: quote",
  group: "LightLab",
  to: "Customer",
  when: "When you send a quote for a lamp commission.",
  vars: { ...commissionVars, quote: "The quoted price" },
  fields: {
    subject: { label: "Subject", default: "Your lamp quote: {quote}" },
    heading: { label: "Heading", default: "Your lamp quote is ready" },
    body: { label: "Body", default: "Happy with it? Say yes and pay by e-Transfer or card, and we'll start making it. Not quite right? Just reply to this email.", long: true },
    button: { label: "Button", default: "See the quote" },
    footer: commissionFooter,
  },
});

export const commissionAcceptedEmail = defineEmail({
  key: "commission-accepted",
  name: "Lamp commission: quote accepted",
  group: "LightLab",
  to: "You",
  when: "When a customer says yes to your quote.",
  vars: { ...commissionVars, quote: "The quoted price" },
  fields: {
    subject: { label: "Subject", default: "{name} accepted the {quote} lamp quote" },
    heading: { label: "Heading", default: "Quote accepted" },
    body: { label: "Body", default: "{name} said yes. It becomes an order as soon as the payment lands (e-Transfer or card).", long: true },
    button: { label: "Button", default: "Open it" },
    footer: commissionFooter,
  },
});

export const commissionDeclinedEmail = defineEmail({
  key: "commission-declined",
  name: "Lamp commission: quote declined",
  group: "LightLab",
  to: "You",
  when: "When a customer passes on your quote.",
  vars: { ...commissionVars, quote: "The quoted price" },
  fields: {
    subject: { label: "Subject", default: "{name} passed on the lamp quote" },
    heading: { label: "Heading", default: "Quote declined" },
    body: { label: "Body", default: "{name} said no thanks to the {quote} quote. You could reply to ask why or offer something else.", long: true },
    footer: commissionFooter,
  },
});

export const lightlabEmails = [
  stockAlertEmail,
  backInStockEmail,
  holdCustomerEmail,
  holdOwnerEmail,
  commissionReceivedEmail,
  commissionNewEmail,
  commissionQuoteEmail,
  commissionAcceptedEmail,
  commissionDeclinedEmail,
];
