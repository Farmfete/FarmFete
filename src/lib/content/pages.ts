/**
 * Every public page's editable text, defined once. The site reads these keys, Admin > Website
 * Content renders a form from them, and the seed fills them. Stored in Page.blocks (JSON) with
 * the SEO title and description on the Page row.
 *
 * Copy rule: say only what's true of FarmFete today. Anything not yet confirmed (distance,
 * address, prices) comes from settings or the pricing engine, and is hidden until it exists.
 */
export type FieldKind = "line" | "text";
export type PageField = { key: string; label: string; kind: FieldKind; hint?: string; default: string };
export type PageDef = { slug: string; path: string; name: string; seoTitle: string; seoDesc: string; fields: PageField[] };

const line = (key: string, label: string, d: string, hint?: string): PageField => ({ key, label, kind: "line", default: d, hint });
const text = (key: string, label: string, d: string, hint?: string): PageField => ({ key, label, kind: "text", default: d, hint });

export const PAGES: PageDef[] = [
  {
    slug: "home", path: "/", name: "Home",
    seoTitle: "FarmFete: a farmstay with three homes, or the whole farm to yourselves",
    seoDesc: "Book Papa's Villa, The Vanity or The Nest, or the entire farm for your group. Pets welcome, meals from our kitchen, bonfires after dark.",
    fields: [
      line("heroHeading", "Hero headline", "Three homes on a quiet farm. Book one, or the whole place.", "One line. Keep it under 70 characters."),
      line("heroSub", "Hero line under the headline", "Pets welcome, meals from our kitchen, bonfires after dark."),
      line("nightsHeading", "Above the nights calendar", "Pick your nights"),
      text("nightsHint", "Help under the nights calendar", "Tap your first night, then your last. Dots show how many homes are still free."),
      line("stayHeading", "Homes section heading", "Where you'll sleep"),
      text("stayIntro", "Homes section intro", "Three separate homes share the farm. Take one for a couple's weekend, or all three when the whole family comes."),
      line("experiencesHeading", "Experiences heading", "Things to add to your stay"),
      line("reviewsHeading", "Reviews heading", "From guests who stayed"),
      line("instagramHeading", "Instagram strip heading", "Recently on the farm"),
      line("faqHeading", "FAQ teaser heading", "Before you book"),
      line("locationHeading", "Location heading", "Getting here"),
    ],
  },
  {
    slug: "stay", path: "/stay", name: "The Stay",
    seoTitle: "The homes at FarmFete: Papa's Villa, The Vanity, The Nest and the entire farm",
    seoDesc: "Sleeping arrangements, amenities, capacity and nightly prices for each home at FarmFete.",
    fields: [
      line("heading", "Heading", "The homes"),
      text("intro", "Intro", "Each home has its own bedrooms and bathrooms. Book them separately, or take the entire farm and have every home, lawn and the pool to your group."),
      text("priceNote", "Price note", "Prices are per night for the base number of guests, before GST. Extra guests, meals and add-ons are shown when you pick dates."),
    ],
  },
  {
    slug: "experiences", path: "/experiences", name: "Experiences & add-ons",
    seoTitle: "Meals, bonfires, barbecues and celebrations at FarmFete",
    seoDesc: "Add farm meals, a bonfire evening, a barbecue dinner or decor to your stay at FarmFete.",
    fields: [
      line("heading", "Heading", "Make more of your stay"),
      text("intro", "Intro", "Add any of these when you book, or ask us once you're here. Prices are before GST."),
      line("mealsHeading", "Meals heading", "Meals from our kitchen"),
      text("mealsIntro", "Meals intro", "Choose a meal plan when you book. Meals are priced per person per night; children under 5 eat free and children from 5 to 9 pay half."),
    ],
  },
  {
    slug: "events", path: "/events", name: "Events & celebrations",
    seoTitle: "Birthdays, offsites and pre-wedding celebrations at FarmFete",
    seoDesc: "Host a birthday, team offsite or family function at FarmFete. Tell us your plans and we'll put together a quote.",
    fields: [
      line("heading", "Heading", "Celebrate on the farm"),
      text("intro", "Intro", "Book the entire farm for your group and we'll help with food, decor and a bonfire. Every event is quoted to your plans."),
      line("formHeading", "Form heading", "Tell us about your event"),
      text("formIntro", "Form intro", "We'll reply on WhatsApp or by phone with availability and a quote."),
    ],
  },
  {
    slug: "gallery", path: "/gallery", name: "Gallery",
    seoTitle: "Photos of FarmFete", seoDesc: "Photos of the homes, lawns, pool and meals at FarmFete, by area and season.",
    fields: [line("heading", "Heading", "Around the farm"), text("intro", "Intro", "Filter by place or season.")],
  },
  {
    slug: "reviews", path: "/reviews", name: "Reviews",
    seoTitle: "Guest reviews of FarmFete", seoDesc: "What guests say after staying at FarmFete.",
    fields: [line("heading", "Heading", "Guest reviews"), text("intro", "Intro", "Every review here comes from a guest who stayed with us and agreed to have it published.")],
  },
  {
    slug: "location", path: "/location", name: "Location & how to reach",
    seoTitle: "How to reach FarmFete", seoDesc: "Address, map and directions to FarmFete.",
    fields: [
      line("heading", "Heading", "How to reach us"),
      text("intro", "Intro", "The map and directions are below. Message us on WhatsApp if you get lost on the way."),
      text("byRoad", "By road", "", "Leave blank to hide."),
      text("byTrain", "By train", "", "Leave blank to hide."),
      text("byAir", "By air", "", "Leave blank to hide."),
      text("nearby", "Nearby", "", "Markets, viewpoints, hospitals. Leave blank to hide."),
    ],
  },
  {
    slug: "house-rules", path: "/house-rules", name: "House rules",
    seoTitle: "House rules at FarmFete", seoDesc: "Check-in and check-out times, pets, smoking and quiet hours at FarmFete.",
    fields: [line("heading", "Heading", "House rules"), text("intro", "Intro", "A few things that keep the farm pleasant for everyone.")],
  },
  {
    slug: "cancellation-policy", path: "/cancellation-policy", name: "Cancellation policy",
    seoTitle: "Cancellation policy at FarmFete", seoDesc: "Refunds and changes to bookings at FarmFete.",
    fields: [
      line("heading", "Heading", "Cancellation policy"),
      text("pending", "Shown until a policy is approved", "Our cancellation policy is being finalised. The terms that apply to your booking are shared with you before you pay."),
    ],
  },
  {
    slug: "faqs", path: "/faqs", name: "FAQs",
    seoTitle: "Questions about staying at FarmFete", seoDesc: "Answers about check-in, pets, meals, children, payment and getting to FarmFete.",
    fields: [line("heading", "Heading", "Questions and answers"), text("intro", "Intro", "Can't find your answer? Message us on WhatsApp.")],
  },
  {
    slug: "contact", path: "/contact", name: "Contact",
    seoTitle: "Contact FarmFete", seoDesc: "Message, call or email FarmFete about a stay or an event.",
    fields: [
      line("heading", "Heading", "Talk to us"),
      text("intro", "Intro", "The quickest way to reach us is WhatsApp. Or leave your details and we'll call you back."),
      line("hours", "Response hours", "", "e.g. We reply between 9 am and 9 pm. Leave blank to hide."),
    ],
  },
];

export const pageDef = (slug: string) => PAGES.find((p) => p.slug === slug);

/** Field values for a page: stored values over defaults (blank stored values stay blank). */
export function pageText(slug: string, blocks: unknown): Record<string, string> {
  const def = pageDef(slug);
  if (!def) return {};
  const stored = (blocks && typeof blocks === "object" ? blocks : {}) as Record<string, unknown>;
  return Object.fromEntries(def.fields.map((f) => [f.key, typeof stored[f.key] === "string" ? (stored[f.key] as string) : f.default]));
}

export const GALLERY_AREAS = ["Papa's Villa", "The Vanity", "The Nest", "Lawns", "Pool", "Dining", "Farm", "Events"] as const;
export const GALLERY_SEASONS = ["Monsoon", "Winter", "Summer"] as const;
