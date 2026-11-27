import Link from "next/link";
import { balances } from "@/server/books/accounts";
import { formatDate } from "@/lib/format/dates";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AccountsTabs, Money } from "@/components/accounts/tabs";

const GROUPS: { title: string; test: (r: { type: string; subtype: string }) => boolean; hint?: string }[] = [
  { title: "Money", test: (r) => ["CASH", "BANK", "GATEWAY_CLEARING"].includes(r.subtype), hint: "Razorpay: collected, not yet paid out to the bank" },
  { title: "Owed to us", test: (r) => r.type === "ASSET" && !["CASH", "BANK", "GATEWAY_CLEARING"].includes(r.subtype) },
  { title: "We owe / hold for others", test: (r) => r.type === "LIABILITY" },
  { title: "Owner", test: (r) => r.type === "EQUITY" },
];

// access: balances (books.statements or books.read)
export default async function AccountsHome() {
  const b = await balances.page();
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Accounts" subtitle={b.lockedThrough ? `Books closed up to ${formatDate(b.lockedThrough)}` : "No day closed yet"} />
      <AccountsTabs current="/manager/accounts" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Cash, bank and Razorpay" value={<Money paise={b.money} />} />
        <Tile label="Guests' money held" value={<Money paise={b.advances.heldPaise} />} sub="Paid ahead; revenue at check-out" />
        <Tile label="Guests owe" value={<Money paise={b.advances.guestsOwePaise} />} sub="Checked out with a balance" />
        <Tile label="Waiting for you" value={<span>{b.pendingExpenses + b.pendingReceipts}</span>} sub={<><Link className="underline" href="/manager/accounts/expenses">{b.pendingExpenses} expenses</Link> · <Link className="underline" href="/staff/approvals">{b.pendingReceipts} payments</Link> to verify</>} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {GROUPS.map((g) => {
          const rows = b.rows.filter(g.test).filter((r) => r.balancePaise !== 0 || r.systemKey);
          if (!rows.length) return null;
          return (
            <Card key={g.title}>
              <CardHeader><CardTitle className="text-base">{g.title}</CardTitle></CardHeader>
              <CardContent>
                <ul className="divide-y text-sm">
                  {rows.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 py-1.5">
                      <Link href={`/manager/accounts/statement?account=${r.id}`} className="underline-offset-4 hover:underline">
                        {r.name}{r.custodian ? <span className="text-muted-foreground"> · {r.custodian.displayName}</span> : null}
                      </Link>
                      <Money paise={r.balancePaise} />
                    </li>
                  ))}
                </ul>
                {g.hint ? <p className="mt-2 text-xs text-muted-foreground">{g.hint}</p> : null}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold">{value}</p>
      {sub ? <p className="text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}
