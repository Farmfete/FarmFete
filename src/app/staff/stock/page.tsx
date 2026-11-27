import { stockOnHand } from "@/server/kitchen/orders";
import { EmptyState, PageHeader } from "@/components/shell/page-header";

export default async function Stock() {
  const items = await stockOnHand.page();
  return (
    <div className="space-y-3">
      <PageHeader title="Stock" />
      {items.length === 0 ? <EmptyState>No stock items yet. Kitchen inventory arrives in R2.</EmptyState> : (
        <ul className="divide-y rounded-lg border bg-card">{items.map((i) => <li key={i.id} className="px-4 py-2">{i.name} <span className="text-muted-foreground">({i.baseUnit})</span></li>)}</ul>
      )}
    </div>
  );
}
