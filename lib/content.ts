/** Website words the owner can edit. Each has a label for the dashboard. */
export const CONTENT_FIELDS = {
  heroTitle: ["Home page: headline", "A whole farm by the lake, for your people only"],
  heroText: ["Home page: line under the headline", "A private 2-acre lakeside farmstay beside Kurud Dam, 20 minutes from Raipur. Book a villa, or take the whole farm."],
  aboutTitle: ["About: heading", "Two villas, four pools, five gardens and one calm lake"],
  aboutText: ["About: text", "FarmFete is made for family staycations, daycations, weekend getaways and group stays with complete privacy. The open lawns host birthday parties, anniversaries, festive celebrations, pre-wedding shoots, intimate weddings and corporate offsites. Book a villa or the entire estate, and enjoy time with your people beside the calm of Kurud Lake."],
  papaText: ["Papa’s Villa: description", "The big family villa, with three bedrooms and room for the cousins too. Six guests are included in the price and up to twelve can stay."],
  nestText: ["The Nest: description", "A one-bedroom villa for two, with space for one more. It suits a quiet weekend, or grandparents who like their own door."],
  farmText: ["Entire Farm: description", "Both villas and the full two acres, with nobody else on the property. The price is both villas together, less 10%."],
  foodTitle: ["Food: heading", "Fresh vegetarian meals from our own kitchen"],
  foodText: ["Food: text", "Breakfast is on us for every guest. Lunch, high tea and dinner are cooked by our in-house chef and charged separately, à la carte or per person. The kitchen is vegetarian only and closes at midnight. Tell us about special requests 24 to 48 hours ahead so we can source what you need."],
  menuTitle: ["Menu page: heading", "What we’ll cook for you"],
  menuText: ["Menu page: introduction", "Every meal follows the format below. Pick the dishes you’d like from each line and our chef will make them fresh. Everything is vegetarian."],
  menu: ["Menu format (meal name on one line, one item on each line below it, then an empty line)", "Lunch\nA choice of beverage\nA choice of soup or appetizer\nA choice of salad\nA choice of add-on sides\nAny 2 main course dishes\nA choice of dal\nA choice of assorted breads\nA choice from a variety of rice\nDessert: day’s sweet with ice cream\n\nHigh tea\nAny 2 light bite appetizers\nAny 2 beverages\n\nDinner\nA choice of beverage\nA choice of soup\nA choice of salad\nA choice of add-on sides\nAny 2 appetizers\nAny 2 main course dishes\nA choice of dal\nA choice of assorted breads\nA choice from a variety of rice\nDessert: day’s sweet with ice cream\n\nBreakfast\nA choice of beverage\nA choice of paratha\nAny 2 breakfast dishes\nFresh fruits"],
  menuNote: ["Menu page: notice period", "Please tell us your menu at least 24 hours before check-in, so the kitchen can plan for it."],
  eventsTitle: ["Events: heading", "Birthdays, haldis, offsites and long dinners on the lawn"],
  eventsText: ["Events: text", "Hosting gives you the entire property and all its amenities for 24 hours, with a chef, service staff and caretakers. Outside catering is allowed with a surcharge."],
  daycationText: ["Daycation: text", "Come for the day with lunch, high tea and the pools. Message us with your date and group size for a price."],
  houseRules: ["House rules (one rule on each line)", "Check-in is from 12:30 pm and check-out is by 10:30 am.\nPets are welcome.\nSmoking is outdoors only.\nThe kitchen is vegetarian, and outside food isn’t allowed during stays.\nA fee may be charged for damage or unusual cleaning."],
  faq: ["Common questions (question on one line, answer below it, then an empty line)", "What are the check-in and check-out times?\nCheck-in is from 12:30 pm and check-out is by 10:30 am.\n\nIs breakfast included?\nYes. Breakfast is complimentary for every guest. Other meals are charged separately and can be settled at check-out.\n\nWhat do you serve for lunch and dinner, and what does it cost?\nOur menu format and charges are at farmfete.in/menu. You can add lunch, high tea or dinner while you book, or later from your booking page, up to 24 hours before check-in. You pay for them at check-out.\n\nHow do children count?\nChildren under 5 stay free. Children aged 5 and over count as guests, and pay the extra-guest charge if your group is larger than the number included.\n\nCan we bring our pets?\nYes, pets are welcome.\n\nCan we bring our own food?\nOutside food isn’t allowed for stays. For events, outside catering is possible with a surcharge.\n\nIs smoking allowed?\nOnly outdoors.\n\nWhat happens in a power cut?\nA diesel generator keeps the lights and some power points running.\n\nIs there a room for our driver?\nNot on the property. Tell us in advance and we’ll help you arrange something nearby."],
  petsTitle: ["Pets: heading (leave both pets boxes empty to hide this section)", "Bring the dog"],
  petsText: ["Pets: text", "Pets are welcome in the villas and on the lawns."],
  visitTitle: ["Getting here: heading", "Beside Kurud Dam, 20 minutes from Raipur"],
  visitText: ["Getting here: text", "Follow the Google Maps pin; it is accurate. The last stretch is rough for low cars, so we suggest an SUV. We don’t have rooms for drivers, so tell us in advance and we’ll help arrange a place nearby."],
  address: ["Address", "Near Kurud Dam, Kurud, Raipur, Chhattisgarh"],
  phone: ["Phone and WhatsApp (10 digits)", "8319005411"],
  email: ["Public email", "farmfete@gmail.com"],
  mapsUrl: ["Google Maps link", "https://www.google.com/maps/search/?api=1&query=FarmFete+Kurud+Raipur"],
  instagram: ["Instagram link", "https://www.instagram.com/farm.fete/"],
  videoUrl: ["Film link (YouTube or Instagram, optional)", ""],
} as const;
export type Content = Record<keyof typeof CONTENT_FIELDS, string>;
export const DEFAULT_CONTENT = Object.fromEntries(Object.entries(CONTENT_FIELDS).map(([k, v]) => [k, v[1]])) as Content;
export type Photos = { hero: string; papa: string[]; nest: string[]; farm: string[]; food: string; events: string; visit: string; gallery: string[] };
export const DEFAULT_PHOTOS: Photos = { hero: "", papa: [], nest: [], farm: [], food: "", events: "", visit: "", gallery: [] };
/** The home page video is kept in pieces of up to 3 MB, 15 MB in all. */
export const VIDEO_PART = 3 * 1024 * 1024, VIDEO_PARTS = 5;
export type Video = { id: string; parts: number };
export const PHOTO_SLOTS: Record<keyof Photos, string> = { hero: "Home page, main photo", papa: "Papa’s Villa", nest: "The Nest", farm: "Entire Farm", food: "Food", events: "Events", visit: "Getting here", gallery: "Gallery" };

/** Rules: one per line. Questions: the question on one line, the answer below it, then an empty line. */
export const ruleLines = (t: string) => t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const faqItems = (t: string): [string, string][] => t.split(/\r?\n\s*\r?\n/).map(ruleLines).filter((l) => l.length > 1).map(([q, ...a]) => [q, a.join(" ")]);
export const menuSections = (t: string): [string, string[]][] => t.split(/\r?\n\s*\r?\n/).map(ruleLines).filter((l) => l.length > 1).map(([h, ...i]) => [h, i]);
/** Turns web addresses inside an answer into links. */
export const linkParts = (t: string): { text: string; href?: string }[] => t.split(/((?:https:\/\/)?(?:www\.)?farmfete\.in(?:\/[\w#/-]*)?|https:\/\/[^\s]*[^\s.,;)])/).filter(Boolean).map((x) => { const own = /^(?:https:\/\/)?(?:www\.)?farmfete\.in(\/.*)?$/.exec(x); return own ? { text: x, href: own[1] ?? "/" } : x.startsWith("https://") ? { text: x, href: x } : { text: x }; });
export const wa = (phone: string, text: string) => `https://wa.me/91${phone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(text)}`;
export const showPhone = (p: string) => { const d = p.replace(/\D/g, "").slice(-10); return `+91 ${d.slice(0, 5)} ${d.slice(5)}`; };
