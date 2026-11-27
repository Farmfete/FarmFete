import { chartOfAccounts } from "@/server/books/accounts";
import { currentActor } from "@/lib/access/guard";
import { todayLocal } from "@/lib/format/dates";
import { accountAction, manualEntryAction, otaRatesAction } from "@/app/actions/accounts";
import { ActionForm, Field, Select } from "@/components/forms/form";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AccountsTabs, Money } from "@/components/accounts/tabs";

const TYPE: Record<string, string> = { ASSET: "Assets", LIABILITY: "Liabilities", EQUITY: "Owner's equity", INCOME: "Income", EXPENSE: "Costs and expenses" };
const SUB: Record<string, string> = { CASH: "Cash", BANK: "Bank", OTHER_ASSET: "Other asset", FIXED_ASSET: "Fixed asset", OTHER_LIABILITY: "Other liability", LOAN: "Loan", ACCOUNTS_PAYABLE: "Payable", CAPITAL: "Capital", DRAWINGS: "Drawings", OTHER_REVENUE: "Income", ACCOMMODATION_REVENUE: "Stay income", FOOD_REVENUE: "Food income", EVENT_REVENUE: "Event income", OPERATING_EXPENSE: "Operating expense", DIRECT_COST: "Direct cost", STAFF_COST: "Staff cost", INTEREST: "Interest" };
const OTA: Record<string, string> = { AIRBNB: "Airbnb", BOOKING_COM: "Booking.com", MAKEMYTRIP: "MakeMyTrip", AGODA: "Agoda", FAMILYFARMS: "FamilyFarms", OTHER: "Other OTA" };

// access: chartOfAccounts (books.read); changes are books.manage
export default async function Chart() {
  const c = await chartOfAccounts.page();
  const actor = await currentActor();
  const manage = actor.kind === "staff" && actor.permissions.has("books.manage");
  const acctOpts = [{ value: "", label: "—" }, ...c.rows.filter((r) => r.isActive && r.systemKey !== "guest_advances").map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))];
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Chart of accounts" subtitle="Rename accounts, add your own, set OTA commission, post opening balances and depreciation" />
      <AccountsTabs current="/manager/accounts/chart" />
      {(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const).map((type) => (
        <section key={type} className="space-y-2">
          <h2 className="font-semibold">{TYPE[type]}</h2>
          <Table>
            <TableHeader><TableRow><TableHead className="w-20">Code</TableHead><TableHead>Name</TableHead><TableHead className="text-right">Balance</TableHead><TableHead className="w-28" /></TableRow></TableHeader>
            <TableBody>
              {c.rows.filter((r) => r.type === type).map((r) => (
                <TableRow key={r.id} className={r.isActive ? undefined : "text-muted-foreground"}>
                  <TableCell className="tabular-nums">{r.code}</TableCell>
                  <TableCell>{r.name}{r.custodian ? <span className="text-muted-foreground"> · held by {r.custodian.displayName}</span> : null}{!r.isActive ? " (off)" : ""}{r.systemKey ? <span className="ml-2 rounded bg-muted px-1.5 text-xs text-muted-foreground">used by the posting rules</span> : null}</TableCell>
                  <TableCell className="text-right"><Money paise={r.balancePaise} /></TableCell>
                  <TableCell>
                    {manage ? (
                      <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Edit</summary>
                        <ActionForm action={accountAction} submitLabel="Save">
                          <input type="hidden" name="id" value={r.id} /><input type="hidden" name="type" value={r.type} /><input type="hidden" name="subtype" value={r.subtype} />
                          <Field name="code" label="Code" defaultValue={r.code} /><Field name="name" label="Name" defaultValue={r.name} />
                          {r.subtype === "BANK" ? <Field name="bankLast4" label="Account ending" defaultValue={r.bankLast4 ?? ""} /> : null}
                          {r.subtype === "CASH" ? <Select name="custodianMembershipId" label="Held by" hint="Takes cash into this box and counts it at closing" defaultValue={r.custodianMembershipId ?? ""} options={[{ value: "", label: "Nobody yet" }, ...c.holders.map((h) => ({ value: h.id, label: h.displayName }))]} /> : null}
                          <Select name="isActive" label="In use" defaultValue={r.isActive ? "on" : "off"} options={[{ value: "on", label: "Yes" }, { value: "off", label: "Switch off" }]} />
                        </ActionForm>
                      </details>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ))}
      {manage ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="text-base">Add an account</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={accountAction} submitLabel="Add" resetOnSuccess>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field name="code" label="Code" placeholder="6100" required />
                  <Field name="name" label="Name" required />
                  <Select name="type" label="Kind" options={Object.keys(c.subtypes).map((t) => ({ value: t, label: TYPE[t] }))} />
                  <Select name="subtype" label="Type" options={Object.values(c.subtypes).flat().filter((v, i, a) => a.indexOf(v) === i).map((s) => ({ value: s, label: SUB[s] ?? s }))} />
                </div>
                <Field name="bankLast4" label="Bank account ending (banks only)" />
              </ActionForm>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">OTA commission</CardTitle><CardDescription>% of the stay before GST, booked as OTA commissions when an OTA guest checks out. A booking can carry its own figure.</CardDescription></CardHeader>
            <CardContent>
              <ActionForm action={otaRatesAction} submitLabel="Save rates">
                <div className="grid gap-3 sm:grid-cols-3">{Object.entries(c.otaRates).map(([k, bp]) => <Field key={k} name={`rate-${k}`} label={`${OTA[k] ?? k} %`} inputMode="decimal" defaultValue={String(bp / 100)} />)}</div>
              </ActionForm>
            </CardContent>
          </Card>
          <Card className="md:col-span-2">
            <CardHeader><CardTitle className="text-base">Manual entry</CardTitle><CardDescription>Opening balances when you start, monthly depreciation, or a correction. Debits must equal credits. Guest advances can&apos;t be posted to by hand.</CardDescription></CardHeader>
            <CardContent>
              <ActionForm action={manualEntryAction} submitLabel="Post entry" resetOnSuccess>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field name="date" label="Date" type="date" defaultValue={todayLocal("Asia/Kolkata")} required />
                  <Select name="kind" label="Kind" options={[{ value: "OPENING_BALANCE", label: "Opening balance" }, { value: "DEPRECIATION", label: "Depreciation" }, { value: "MANUAL", label: "Other" }]} />
                  <Field name="memo" label="Description" required />
                </div>
                <div className="space-y-2">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div key={i} className="grid gap-2 sm:grid-cols-[1fr_9rem_9rem]">
                      <Select name={`acct-${i}`} label={i === 0 ? "Account" : ""} options={acctOpts} />
                      <Field name={`dr-${i}`} label={i === 0 ? "Debit (₹)" : ""} inputMode="decimal" />
                      <Field name={`cr-${i}`} label={i === 0 ? "Credit (₹)" : ""} inputMode="decimal" />
                    </div>
                  ))}
                </div>
              </ActionForm>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
