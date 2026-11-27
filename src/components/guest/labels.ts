/** Words a guest understands for each booking state. */
export const STATUS_LABEL: Record<string, string> = {
  AWAITING_PAYMENT: "Waiting for payment", HELD: "Held", CONFIRMED: "Confirmed", PRE_ARRIVAL: "Confirmed · arriving soon",
  CHECKED_IN: "Staying now", CHECKED_OUT: "Stayed", CLOSED: "Stayed", HOLD_EXPIRED: "Not completed", CANCELLED: "Cancelled",
  NO_SHOW: "Missed", PAYMENT_CONFLICT: "Payment received · we'll call you",
};
export const MEAL_LABEL: Record<string, string> = { BREAKFAST: "Breakfast", LUNCH: "Lunch", SNACKS: "Evening snacks", DINNER: "Dinner", BBQ: "Barbecue" };
export const DIET_LABEL: Record<string, string> = { VEG: "Veg", NON_VEG: "Non-veg", JAIN: "Jain", VEGAN: "Vegan", EGGETARIAN: "Eggetarian", UNSPECIFIED: "Not chosen" };
export const CHANGE_LABEL: Record<string, string> = { DATES: "New dates", GUESTS: "Guest count", ADDONS: "Add-ons", CANCEL: "Cancellation" };
export const inr = (p: number) => `${p < 0 ? "−" : ""}₹${Math.round(Math.abs(p) / 100).toLocaleString("en-IN")}`;
