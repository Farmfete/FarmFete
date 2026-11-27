import { redirect } from "next/navigation";

// access: shell — redirect only; the target page is guarded.
export default function ManagerHome() {
  redirect("/manager/bookings");
}
