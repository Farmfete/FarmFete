/**
 * The built-in templates: every message the system can send, its variables, and the default
 * wording. Admin edits create versioned NotificationTemplate rows that override these; until
 * then the defaults are used. WhatsApp messages only go out on a template Meta has approved
 * (synced from Meta); the text here mirrors what should be submitted for approval.
 */

export type Channel = "EMAIL" | "WHATSAPP" | "SMS" | "IN_APP";
export type TemplateGroup = "guest" | "staff" | "marketing";

export type TemplateDef = {
  key: string;
  group: TemplateGroup;
  title: string;
  when: string;
  channels: Channel[];
  /** Variables this message can use (shown in the editor). */
  variables: string[];
  defaults: Partial<Record<Channel, { subject?: string; body: string }>>;
  /** Suggested Meta template name + parameter order to submit for approval. */
  whatsapp?: { name: string; params: string[] };
  enabledByDefault: boolean;
  /** Email attachment produced at send time. */
  attach?: "bill" | "receipt";
};

export const VARIABLE_HELP: Record<string, string> = {
  guest_name: "Guest's first name",
  property_name: "FarmFete",
  booking_code: "Booking ID, e.g. FF-2612-014",
  checkin_date: "Check-in date, e.g. Thu 10 Dec 2026",
  checkout_date: "Check-out date",
  checkin_time: "Check-in from, e.g. 12:30 pm",
  checkout_time: "Check-out by, e.g. 10:30 am",
  nights: "Number of nights",
  units: "Homes booked",
  guests: "e.g. 2 adults, 1 child, 1 pet",
  addons: "Add-ons booked",
  meals: "Meal plan",
  price_table: "Price breakdown (a table in email)",
  total: "Total incl. GST",
  paid: "Paid so far",
  due: "Balance due (empty when nothing is due)",
  pay_link: "Link to pay the balance",
  quote_units: "Home(s) quoted",
  quote_dates: "Dates quoted, e.g. Sat 10 Jan to Mon 12 Jan 2027",
  quote_guests: "Party quoted, e.g. 4 adults, 1 child",
  quote_lines: "Price breakdown of the quote",
  quote_total: "Quote total incl. GST",
  quote_valid_until: "Date the quote (and any held dates) expires",
  pay_now_link: "Razorpay link to pay now and confirm (empty when dates aren't held)",
  pay_now_amount: "Amount the pay-now link is for",
  portal_link: "Guest page for this booking",
  form_link: "Arrival form link",
  form_opens_on: "Date the arrival form opens",
  form_pending: "Set when the arrival form isn't filled in yet",
  pending_items: "What's still to do (balance, arrival form)",
  policy_summary: "Cancellation policy, short",
  house_rules: "House rules",
  maps_link: "Google Maps pin",
  directions: "Directions text",
  caretaker_name: "Caretaker's name",
  caretaker_phone: "Caretaker's number",
  what_to_carry: "What to carry",
  wifi_name: "Wi-Fi network",
  wifi_password: "Wi-Fi password",
  emergency_contacts: "Emergency contacts",
  review_link: "Review form",
  rebook_link: "Book again (same home)",
  offer_code: "Promo code for the offer",
  enquiry_dates: "Dates asked about",
  availability: "What's free for those dates",
  brochure_link: "Brochure / homes page",
  changes: "What changed (old → new)",
  refund_amount: "Refund amount",
  refund_status: "Refund status",
  note: "Note from our manager",
  amount: "Amount received",
  receipt_number: "Receipt number",
  unsubscribe_link: "Opt-out link (marketing)",
  staff_name: "Staff member's name",
  role_title: "Role (Kitchen, Caretaker…)",
  date: "Date",
  digest: "The digest content",
  alert_title: "Alert title",
  detail: "Alert detail",
  link: "Link in the staff app",
  minutes: "Minutes since the alert",
};

const sign = "\n\nWarmly,\nThe FarmFete family";

export const TEMPLATES: TemplateDef[] = [
  // ── guest journey ─────────────────────────────────────────────────────────
  {
    key: "guest.enquiry_received", group: "guest", title: "Enquiry received", when: "Right after a website enquiry", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "enquiry_dates", "availability", "brochure_link", "property_name"],
    defaults: {
      EMAIL: { subject: "Thanks for writing to FarmFete", body: "Hi {{guest_name}},\n\nThank you for your enquiry. We'll call or WhatsApp you shortly.\n\n{{#enquiry_dates}}For {{enquiry_dates}}:\n\n{{availability}}{{/enquiry_dates}}\n\nHave a look around our homes: {{brochure_link}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, thank you for your enquiry with FarmFete! {{#enquiry_dates}}For {{enquiry_dates}}: {{availability}}. {{/enquiry_dates}}Our homes: {{brochure_link}}. We'll be in touch shortly." },
    },
    whatsapp: { name: "enquiry_received", params: ["guest_name", "enquiry_dates", "availability", "brochure_link"] },
  },
  {
    key: "guest.quote", group: "guest", title: "Quote", when: "When staff send a quote from the Query Directory", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "property_name", "quote_units", "quote_dates", "quote_guests", "quote_lines", "quote_total", "quote_valid_until", "pay_now_link", "pay_now_amount"],
    defaults: {
      EMAIL: {
        subject: "Your FarmFete quote: {{quote_units}}, {{quote_dates}}",
        body: "Hi {{guest_name}},\n\nHere is your quote.\n\n- **Stay** {{quote_units}}, {{quote_dates}}\n- **Guests** {{quote_guests}}\n\n{{quote_lines}}\n\n**Total {{quote_total}}** (incl. GST)\n\n{{#pay_now_link}}We're holding these dates for you until {{quote_valid_until}}. Pay {{pay_now_amount}} here to confirm: {{pay_now_link}}{{/pay_now_link}}{{^pay_now_link}}This price is valid until {{quote_valid_until}}, subject to availability. Reply to this email or WhatsApp us to book.{{/pay_now_link}}" + sign,
      },
      WHATSAPP: { body: "Hi {{guest_name}}, your FarmFete quote: {{quote_units}}, {{quote_dates}}, {{quote_guests}}. Total {{quote_total}} incl. GST. {{#pay_now_link}}Dates held till {{quote_valid_until}}. Pay {{pay_now_amount}} to confirm: {{pay_now_link}}{{/pay_now_link}}{{^pay_now_link}}Valid till {{quote_valid_until}}. Reply here to book.{{/pay_now_link}}" },
    },
    whatsapp: { name: "quote_sent", params: ["guest_name", "quote_units", "quote_dates", "quote_total", "quote_valid_until", "pay_now_link"] },
  },
  {
    key: "guest.booking_confirmed", group: "guest", title: "Booking confirmed", when: "When the payment confirms the booking", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true, attach: "bill",
    variables: ["guest_name", "booking_code", "checkin_date", "checkout_date", "nights", "units", "guests", "addons", "meals", "price_table", "total", "paid", "due", "pay_link", "policy_summary", "portal_link", "checkin_time", "checkout_time"],
    defaults: {
      EMAIL: {
        subject: "You're booked: {{units}}, {{checkin_date}} ({{booking_code}})",
        body: "Hi {{guest_name}},\n\nYour stay is confirmed. We can't wait to host you.\n\n- **Booking** {{booking_code}}\n- **Stay** {{units}}, {{checkin_date}} to {{checkout_date}} ({{nights}} nights)\n- **Guests** {{guests}}\n{{#addons}}- **Add-ons** {{addons}}\n{{/addons}}- **Meals** {{meals}}\n- **Check-in** from {{checkin_time}}, check-out by {{checkout_time}}\n\n{{price_table}}\n\nPaid {{paid}}.{{#due}} Balance {{due}}, due before you arrive. We'll send a payment link a week ahead, or pay any time: {{pay_link}}{{/due}}\n\n**Cancellation:** {{policy_summary}}\n\nYour booking, bill and arrival form: {{portal_link}}" + sign,
      },
      WHATSAPP: { body: "Hi {{guest_name}}, your FarmFete stay is confirmed! Booking {{booking_code}}: {{units}}, {{checkin_date}} to {{checkout_date}}, {{guests}}. Paid {{paid}}{{#due}}, balance {{due}}{{/due}}. Details and bill: {{portal_link}}" },
    },
    whatsapp: { name: "booking_confirmed", params: ["guest_name", "booking_code", "units", "checkin_date", "checkout_date", "guests", "paid", "due", "portal_link"] },
  },
  {
    key: "guest.payment_received", group: "guest", title: "Payment received", when: "Every payment we receive", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true, attach: "receipt",
    variables: ["guest_name", "amount", "receipt_number", "booking_code", "paid", "due", "portal_link"],
    defaults: {
      EMAIL: { subject: "Receipt {{receipt_number}}: {{amount}} received", body: "Hi {{guest_name}},\n\nWe've received {{amount}} for booking {{booking_code}}. Your receipt {{receipt_number}} is attached.\n\nPaid so far {{paid}}.{{#due}} Balance {{due}}.{{/due}}{{^due}} Nothing more to pay.{{/due}}\n\n{{portal_link}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, we've received {{amount}} for booking {{booking_code}} (receipt {{receipt_number}}). {{#due}}Balance {{due}}.{{/due}}{{^due}}You're fully paid.{{/due}} {{portal_link}}" },
    },
    whatsapp: { name: "payment_received", params: ["guest_name", "amount", "booking_code", "receipt_number", "due", "portal_link"] },
  },
  {
    key: "guest.t7", group: "guest", title: "A week before: balance + arrival form", when: "7 days before check-in (Property: balance link days)", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "checkin_date", "due", "pay_link", "form_link", "form_opens_on", "portal_link"],
    defaults: {
      EMAIL: { subject: "A week to go: {{checkin_date}}", body: "Hi {{guest_name}},\n\nOne week until your FarmFete stay on {{checkin_date}}.\n\n{{#due}}**Balance {{due}}**: pay securely here: {{pay_link}}\n\n{{/due}}**Arrival form:** tell us who's coming, what everyone eats and when you'll arrive. It opens on {{form_opens_on}}: {{form_link}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, a week to go until {{checkin_date}}! {{#due}}Balance {{due}}: {{pay_link}}. {{/due}}Please fill in your arrival form (opens {{form_opens_on}}): {{form_link}}" },
    },
    whatsapp: { name: "stay_week_before", params: ["guest_name", "checkin_date", "due", "pay_link", "form_opens_on", "form_link"] },
  },
  {
    key: "guest.t3", group: "guest", title: "3 days before: reminder", when: "3 days before check-in, only if the balance or arrival form is pending", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "checkin_date", "pending_items", "due", "pay_link", "form_pending", "form_link"],
    defaults: {
      EMAIL: { subject: "Before {{checkin_date}}: {{pending_items}}", body: "Hi {{guest_name}},\n\nJust a reminder before your stay on {{checkin_date}}:\n\n{{#due}}- Balance {{due}}: {{pay_link}}\n{{/due}}{{#form_pending}}- Arrival form: {{form_link}}\n{{/form_pending}}\nThank you!" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, before your stay on {{checkin_date}} please complete: {{pending_items}}. {{#due}}Pay {{due}}: {{pay_link}} {{/due}}{{#form_pending}}Arrival form: {{form_link}}{{/form_pending}}" },
    },
    whatsapp: { name: "stay_reminder", params: ["guest_name", "checkin_date", "pending_items", "pay_link", "form_link"] },
  },
  {
    key: "guest.t1", group: "guest", title: "Day before: getting here", when: "The day before check-in", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "checkin_date", "checkin_time", "maps_link", "directions", "caretaker_name", "caretaker_phone", "what_to_carry", "house_rules", "due", "pay_link"],
    defaults: {
      EMAIL: { subject: "See you tomorrow: getting to FarmFete", body: "Hi {{guest_name}},\n\nSee you tomorrow! Check-in is from {{checkin_time}}.\n\n**Location:** {{maps_link}}\n{{#directions}}\n{{directions}}\n{{/directions}}\n\n**Your caretaker:** {{caretaker_name}}, {{caretaker_phone}}. Call when you're about 30 minutes away.\n\n{{#what_to_carry}}**What to carry:**\n{{what_to_carry}}\n\n{{/what_to_carry}}**House rules:**\n{{house_rules}}\n\n{{#due}}Balance still due: {{due}}. {{pay_link}}{{/due}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, see you tomorrow! Check-in from {{checkin_time}}. Location: {{maps_link}}. Your caretaker {{caretaker_name}}: {{caretaker_phone}}. {{#due}}Balance due {{due}}: {{pay_link}}{{/due}}" },
    },
    whatsapp: { name: "stay_day_before", params: ["guest_name", "checkin_time", "maps_link", "caretaker_name", "caretaker_phone", "due"] },
  },
  {
    key: "guest.checkin_day", group: "guest", title: "Check-in day: welcome", when: "Check-in day, at check-in time", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "wifi_name", "wifi_password", "emergency_contacts", "caretaker_name", "caretaker_phone", "checkout_time", "portal_link"],
    defaults: {
      EMAIL: { subject: "Welcome to FarmFete", body: "Welcome, {{guest_name}}!\n\n**Wi-Fi:** {{wifi_name}}, password {{wifi_password}}\n\n**Caretaker:** {{caretaker_name}}, {{caretaker_phone}}\n\n**Emergency contacts:**\n{{emergency_contacts}}\n\nCheck-out is by {{checkout_time}}. Enjoy your stay." + sign },
      WHATSAPP: { body: "Welcome to FarmFete, {{guest_name}}! Wi-Fi: {{wifi_name}} / {{wifi_password}}. Caretaker {{caretaker_name}}: {{caretaker_phone}}. Emergency: {{emergency_contacts}}. Check-out by {{checkout_time}}." },
    },
    whatsapp: { name: "stay_welcome", params: ["guest_name", "wifi_name", "wifi_password", "caretaker_name", "caretaker_phone", "emergency_contacts", "checkout_time"] },
  },
  {
    key: "guest.thank_you", group: "guest", title: "After the stay: thank you", when: "The day after check-out", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "review_link", "rebook_link", "offer_code"],
    defaults: {
      EMAIL: { subject: "Thank you for staying with us", body: "Hi {{guest_name}},\n\nThank you for staying at FarmFete. We hope you went home rested.\n\nHow was it? Your review helps us and future guests: {{review_link}}\n\nCome back any time: {{rebook_link}}{{#offer_code}} — use **{{offer_code}}** for a returning-guest rate.{{/offer_code}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, thank you for staying at FarmFete! How was it? {{review_link}} Come back soon: {{rebook_link}}{{#offer_code}} (code {{offer_code}}){{/offer_code}}" },
    },
    whatsapp: { name: "stay_thank_you", params: ["guest_name", "review_link", "rebook_link", "offer_code"] },
  },
  {
    key: "guest.booking_updated", group: "guest", title: "Booking changed", when: "When a change to the booking is approved", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "booking_code", "changes", "price_table", "total", "paid", "due", "refund_status", "note", "portal_link"],
    defaults: {
      EMAIL: { subject: "Your booking {{booking_code}} has been updated", body: "Hi {{guest_name}},\n\nYour booking has been updated:\n\n{{changes}}\n\n{{price_table}}\n\nPaid {{paid}}.{{#due}} Balance {{due}}.{{/due}}{{#refund_status}}\n\n**Refund:** {{refund_status}}{{/refund_status}}{{#note}}\n\n{{note}}{{/note}}\n\n{{portal_link}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, booking {{booking_code}} is updated: {{changes}}. New total {{total}}{{#due}}, balance {{due}}{{/due}}. {{#refund_status}}Refund: {{refund_status}}. {{/refund_status}}{{portal_link}}" },
    },
    whatsapp: { name: "booking_updated", params: ["guest_name", "booking_code", "changes", "total", "due", "refund_status", "portal_link"] },
  },
  {
    key: "guest.change_declined", group: "guest", title: "Change not possible", when: "When a requested change is declined", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "booking_code", "note", "portal_link"],
    defaults: {
      EMAIL: { subject: "About your change to {{booking_code}}", body: "Hi {{guest_name}},\n\nWe're sorry, we couldn't make the change you asked for on {{booking_code}}.{{#note}}\n\n{{note}}{{/note}}\n\nYour booking stays as it was: {{portal_link}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, sorry, we couldn't make the change to booking {{booking_code}}. {{note}} Your booking is unchanged: {{portal_link}}" },
    },
    whatsapp: { name: "change_declined", params: ["guest_name", "booking_code", "note", "portal_link"] },
  },
  {
    key: "guest.booking_cancelled", group: "guest", title: "Booking cancelled", when: "When a booking is cancelled", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "booking_code", "refund_amount", "refund_status", "portal_link"],
    defaults: {
      EMAIL: { subject: "Booking {{booking_code}} cancelled", body: "Hi {{guest_name}},\n\nYour booking {{booking_code}} is cancelled.{{#refund_amount}}\n\n**Refund {{refund_amount}}:** {{refund_status}}. It goes back to the payment you used.{{/refund_amount}}\n\nWe hope to host you another time." + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, booking {{booking_code}} is cancelled. {{#refund_amount}}Refund {{refund_amount}}: {{refund_status}}.{{/refund_amount}} We hope to see you another time." },
    },
    whatsapp: { name: "booking_cancelled", params: ["guest_name", "booking_code", "refund_amount", "refund_status"] },
  },
  {
    key: "guest.refund_update", group: "guest", title: "Refund sent", when: "When Razorpay completes a refund", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: true,
    variables: ["guest_name", "booking_code", "refund_amount", "refund_status", "portal_link"],
    defaults: {
      EMAIL: { subject: "Your refund of {{refund_amount}}", body: "Hi {{guest_name}},\n\nYour refund of {{refund_amount}} for {{booking_code}}: {{refund_status}}.\n\n{{portal_link}}" + sign },
      WHATSAPP: { body: "Hi {{guest_name}}, your refund of {{refund_amount}} for {{booking_code}}: {{refund_status}}." },
    },
    whatsapp: { name: "refund_update", params: ["guest_name", "refund_amount", "booking_code", "refund_status"] },
  },
  // ── marketing (opt-out respected; off until switched on) ───────────────────
  {
    key: "marketing.birthday", group: "marketing", title: "Birthday wishes", when: "On the guest's birthday (from their contact record)", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: false,
    variables: ["guest_name", "offer_code", "rebook_link", "unsubscribe_link"],
    defaults: {
      EMAIL: { subject: "Happy birthday, {{guest_name}}!", body: "Happy birthday, {{guest_name}}!\n\nCelebrate with a few quiet days on the farm.{{#offer_code}} Use **{{offer_code}}** for a birthday treat.{{/offer_code}} {{rebook_link}}" + sign + "\n\nDon't want these? {{unsubscribe_link}}" },
      WHATSAPP: { body: "Happy birthday, {{guest_name}}! From all of us at FarmFete. {{#offer_code}}A treat for you: {{offer_code}}. {{/offer_code}}{{rebook_link}} Reply STOP to opt out." },
    },
    whatsapp: { name: "birthday_wishes", params: ["guest_name", "offer_code", "rebook_link"] },
  },
  {
    key: "marketing.anniversary", group: "marketing", title: "Anniversary wishes", when: "On the guest's anniversary", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: false,
    variables: ["guest_name", "offer_code", "rebook_link", "unsubscribe_link"],
    defaults: {
      EMAIL: { subject: "Happy anniversary from FarmFete", body: "Happy anniversary, {{guest_name}}!\n\nMark it with a getaway.{{#offer_code}} Use **{{offer_code}}**.{{/offer_code}} {{rebook_link}}" + sign + "\n\nDon't want these? {{unsubscribe_link}}" },
      WHATSAPP: { body: "Happy anniversary, {{guest_name}}! {{#offer_code}}Celebrate with us: {{offer_code}}. {{/offer_code}}{{rebook_link}} Reply STOP to opt out." },
    },
    whatsapp: { name: "anniversary_wishes", params: ["guest_name", "offer_code", "rebook_link"] },
  },
  {
    key: "marketing.winback", group: "marketing", title: "We miss you", when: "6 months after a guest's last stay, if they haven't booked again", channels: ["EMAIL", "WHATSAPP"], enabledByDefault: false,
    variables: ["guest_name", "offer_code", "rebook_link", "unsubscribe_link"],
    defaults: {
      EMAIL: { subject: "It's been a while, {{guest_name}}", body: "Hi {{guest_name}},\n\nThe farm misses you.{{#offer_code}} Come back with **{{offer_code}}**.{{/offer_code}} {{rebook_link}}" + sign + "\n\nDon't want these? {{unsubscribe_link}}" },
      WHATSAPP: { body: "Hi {{guest_name}}, the farm misses you! {{#offer_code}}Code {{offer_code}} for your next stay. {{/offer_code}}{{rebook_link}} Reply STOP to opt out." },
    },
    whatsapp: { name: "winback_offer", params: ["guest_name", "offer_code", "rebook_link"] },
  },
  // ── staff ─────────────────────────────────────────────────────────────────
  {
    key: "staff.new_booking", group: "staff", title: "New booking", when: "A booking is confirmed (manager, caretaker; kitchen when meals are included)", channels: ["IN_APP", "WHATSAPP"], enabledByDefault: true,
    variables: ["booking_code", "guest_name", "units", "checkin_date", "checkout_date", "guests", "meals", "addons", "link"],
    defaults: {
      IN_APP: { subject: "New booking {{booking_code}}", body: "{{units}}, {{checkin_date}} → {{checkout_date}}. {{guests}}. Meals: {{meals}}.{{#addons}} Add-ons: {{addons}}.{{/addons}}" },
      WHATSAPP: { body: "New booking {{booking_code}}: {{guest_name}}, {{units}}, {{checkin_date}} to {{checkout_date}}, {{guests}}. Meals: {{meals}}. {{link}}" },
    },
    whatsapp: { name: "staff_new_booking", params: ["booking_code", "guest_name", "units", "checkin_date", "checkout_date", "guests", "meals", "link"] },
  },
  {
    key: "staff.change", group: "staff", title: "What changed (acknowledge)", when: "Any change to dates, guests, ETA, meals, diets, add-ons or amount due; each affected role", channels: ["IN_APP", "WHATSAPP"], enabledByDefault: true,
    variables: ["booking_code", "guest_name", "checkin_date", "changes", "link"],
    defaults: {
      IN_APP: { subject: "Changed: {{booking_code}} ({{checkin_date}})", body: "{{changes}}" },
      WHATSAPP: { body: "Change to {{booking_code}} ({{guest_name}}, {{checkin_date}}): {{changes}}. Please acknowledge: {{link}}" },
    },
    whatsapp: { name: "staff_booking_change", params: ["booking_code", "guest_name", "checkin_date", "changes", "link"] },
  },
  {
    key: "staff.escalation", group: "staff", title: "Not acknowledged (escalation)", when: "An alert unacknowledged after the escalation time (default 1 hour)", channels: ["IN_APP", "WHATSAPP"], enabledByDefault: true,
    variables: ["staff_name", "alert_title", "minutes", "booking_code", "changes", "link"],
    defaults: {
      IN_APP: { subject: "Not acknowledged: {{alert_title}}", body: "{{staff_name}} hasn't acknowledged this for {{minutes}} minutes.\n{{changes}}" },
      WHATSAPP: { body: "{{staff_name}} hasn't acknowledged \"{{alert_title}}\" for {{minutes}} minutes. {{changes}} {{link}}" },
    },
    whatsapp: { name: "staff_escalation", params: ["staff_name", "alert_title", "minutes", "changes", "link"] },
  },
  {
    key: "staff.digest", group: "staff", title: "Daily digest", when: "Every day at 8 am, per role", channels: ["IN_APP", "WHATSAPP", "EMAIL"], enabledByDefault: true,
    variables: ["staff_name", "role_title", "date", "digest", "link"],
    defaults: {
      IN_APP: { subject: "Today, {{date}}", body: "{{digest}}" },
      WHATSAPP: { body: "Good morning {{staff_name}}. {{role_title}} digest for {{date}}: {{digest}}" },
      EMAIL: { subject: "FarmFete today: {{date}}", body: "Good morning {{staff_name}},\n\n{{digest}}\n\n{{link}}" },
    },
    whatsapp: { name: "staff_daily_digest", params: ["staff_name", "role_title", "date", "digest"] },
  },
  {
    key: "staff.alert", group: "staff", title: "Other staff alerts", when: "Payment conflicts, refunds to send, guest requests, reviews, money to collect", channels: ["IN_APP", "WHATSAPP"], enabledByDefault: true,
    variables: ["alert_title", "booking_code", "detail", "link"],
    defaults: {
      IN_APP: { subject: "{{alert_title}}", body: "{{#booking_code}}{{booking_code}}: {{/booking_code}}{{detail}}" },
      WHATSAPP: { body: "{{alert_title}}{{#booking_code}} ({{booking_code}}){{/booking_code}}: {{detail}} {{link}}" },
    },
    whatsapp: { name: "staff_alert", params: ["alert_title", "booking_code", "detail", "link"] },
  },
];

export const TEMPLATE_BY_KEY = Object.fromEntries(TEMPLATES.map((t) => [t.key, t])) as Record<string, TemplateDef>;
