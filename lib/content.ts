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
  eventsTitle: ["Events: heading", "Birthdays, haldis, offsites and long dinners on the lawn"],
  eventsText: ["Events: text", "Hosting gives you the entire property and all its amenities for 24 hours, with a chef, service staff and caretakers. Outside catering is allowed with a surcharge."],
  daycationText: ["Daycation: text", "Come for the day with lunch, high tea and the pools. Message us with your date and group size for a price."],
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
export const PHOTO_SLOTS: Record<keyof Photos, string> = { hero: "Home page, main photo", papa: "Papa’s Villa", nest: "The Nest", farm: "Entire Farm", food: "Food", events: "Events", visit: "Getting here", gallery: "Gallery" };

export const FAQ: [string, string][] = [
  ["What are the check-in and check-out times?", "Check-in is from 12:30 pm and check-out is by 10:30 am."],
  ["Is breakfast included?", "Yes. Breakfast is complimentary for every guest. Other meals are charged separately and can be settled at check-out."],
  ["How do children count?", "Children under 5 stay free. Children aged 5 and over count as guests, and pay the extra-guest charge if your group is larger than the number included."],
  ["Can we bring our pets?", "Yes, pets are welcome."],
  ["Can we bring our own food?", "Outside food isn’t allowed for stays. For events, outside catering is possible with a surcharge."],
  ["Is smoking allowed?", "Only outdoors."],
  ["What happens in a power cut?", "A diesel generator keeps the lights and some power points running."],
  ["Is there a room for our driver?", "Not on the property. Tell us in advance and we’ll help you arrange something nearby."],
];
export const wa = (phone: string, text: string) => `https://wa.me/91${phone.replace(/\D/g, "").slice(-10)}?text=${encodeURIComponent(text)}`;
export const showPhone = (p: string) => { const d = p.replace(/\D/g, "").slice(-10); return `+91 ${d.slice(0, 5)} ${d.slice(5)}`; };
