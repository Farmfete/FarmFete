import { AlertsPage } from "@/components/alerts/alerts-page";

// access: myAlerts (people.self, own alerts only) inside AlertsPage
export default async function ManagerAlerts({ searchParams }: PageProps<"/manager/alerts">) {
  const sp = await searchParams;
  return <AlertsPage base="/manager" show={sp.all ? "all" : "open"} />;
}
