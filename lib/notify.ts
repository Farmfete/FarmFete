import { sendConfirmation, sendEmail } from "./email"; import { getConfig } from "./settings";
export async function notify(r: { booking: any; paid: number }) {
  if (r.booking.status === "confirmed") return sendConfirmation(r.booking, r.paid);
  if (r.booking.status === "review") await sendEmail((await getConfig()).notifyEmail, `Please check booking ${r.booking.code}: paid, but not confirmed`, [`${r.booking.name} (${r.booking.phone}) has paid, but the dates were taken or the amount was short. Open the dashboard to move the stay or refund it.`]);
}
