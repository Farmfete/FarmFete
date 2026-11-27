import { AlertsPage } from "@/components/alerts/alerts-page";

// access: myAlerts (people.self, own alerts only) inside AlertsPage
export default async function StaffAlerts({ searchParams }: PageProps<"/staff/alerts">) {
  const sp = await searchParams;
  return <AlertsPage base="/staff" show={sp.all ? "all" : "open"} />;
}
