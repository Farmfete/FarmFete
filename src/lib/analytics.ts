/**
 * GA4 + Meta Pixel events from the browser. Scripts load only after the visitor allows
 * analytics (see components/site/analytics.tsx); before that, events are dropped.
 */
type Params = { currency?: "INR"; value?: number; items?: { item_id: string; item_name: string; price?: number; quantity?: number }[]; transaction_id?: string; [k: string]: unknown };
type Gtag = (...args: unknown[]) => void;
type Fbq = (...args: unknown[]) => void;

const PIXEL_EVENT: Record<string, string> = { view_item: "ViewContent", begin_checkout: "InitiateCheckout", add_payment_info: "AddPaymentInfo", purchase: "Purchase", generate_lead: "Lead" };

export function track(event: "view_item" | "begin_checkout" | "add_payment_info" | "purchase" | "generate_lead" | "select_dates", params: Params = {}) {
  if (typeof window === "undefined") return;
  const w = window as unknown as { gtag?: Gtag; fbq?: Fbq };
  w.gtag?.("event", event, params);
  const pixel = PIXEL_EVENT[event];
  if (pixel && w.fbq) {
    w.fbq("track", pixel, {
      currency: params.currency, value: params.value,
      content_ids: params.items?.map((i) => i.item_id), content_type: "product",
    }, params.transaction_id ? { eventID: params.transaction_id } : undefined);
  }
}

/** Rupees with no decimals for analytics values. */
export const rupees = (paise: number) => Math.round(paise / 100);
