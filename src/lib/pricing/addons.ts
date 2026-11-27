/** Add-on pricing. Price types are the three you defined: per booking / per person / per night. */

export type AddOnPriceType = "PER_BOOKING" | "PER_PERSON" | "PER_NIGHT";

export const PRICE_TYPE_LABEL: Record<AddOnPriceType, string> = {
  PER_BOOKING: "per booking",
  PER_PERSON: "per person",
  PER_NIGHT: "per night",
};

/** Total for one add-on line, in paise. `quantity` multiplies (e.g. 2 bonfires). */
export function addOnTotalPaise(
  addOn: { priceType: AddOnPriceType; pricePaise: number },
  stay: { guests: number; nights: number; quantity?: number },
): number {
  const qty = stay.quantity ?? 1;
  if (!Number.isInteger(qty) || qty < 1) throw new RangeError("quantity must be a positive integer");
  if (!Number.isInteger(stay.guests) || stay.guests < 1) throw new RangeError("guests must be a positive integer");
  if (!Number.isInteger(stay.nights) || stay.nights < 0) throw new RangeError("nights must be 0 or more");
  const units =
    addOn.priceType === "PER_BOOKING" ? 1 : addOn.priceType === "PER_PERSON" ? stay.guests : Math.max(1, stay.nights);
  const total = addOn.pricePaise * units * qty;
  if (!Number.isSafeInteger(total)) throw new RangeError("add-on total out of range");
  return total;
}
