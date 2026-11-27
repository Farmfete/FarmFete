import { AlertsPage } from "@/components/alerts/alerts-page";

// access: myAlerts (people.self, own alerts only) inside AlertsPage
export default async function AdminAlerts({ searchParams }: PageProps<"/admin/alerts">) {
  const sp = await searchParams;
  return <AlertsPage base="/admin" show={sp.all ? "all" : "open"} />;
}
