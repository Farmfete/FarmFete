import { kitchenQueue } from "@/server/kitchen/orders";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/shell/page-header";

export default async function Orders() {
  const orders = await kitchenQueue.page();
  return (
    <div className="space-y-3">
      <PageHeader title="Orders" subtitle="À la carte queue" />
      {orders.length === 0 ? <EmptyState>No open orders.</EmptyState> : null}
      {orders.map((o) => (
        <Card key={o.id}>
          <CardHeader><CardTitle>{o.booking.code} · {o.status.toLowerCase()}</CardTitle></CardHeader>
          <CardContent><ul className="text-sm">{o.kitchenOrderItems.map((i, k) => <li key={k}>{i.quantity} × {i.menuItem.name}</li>)}</ul></CardContent>
        </Card>
      ))}
    </div>
  );
}
