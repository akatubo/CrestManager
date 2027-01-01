import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { FinancePage, QueryState, naira, selectClass, showDate, useFinanceAction } from "@/components/finance/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { lagosDate } from "@shared/rent";
import type { FeeInvoice, Settlement } from "@shared/schema";

type Balance = { counterpartyId: string; name: string; managerOwes: string | null; unassigned: string };
type SettlementRow = Settlement & { counterpartyName: string; awaitingMe: boolean };
type InvoiceRow = FeeInvoice & { counterpartyName: string };

export default function Balances() {
  const { user } = useAuth();
  // Settling up and fee invoices stay with the company's main account.
  const owner = !useAccess().team;
  const [, navigate] = useLocation();
  const me = user?.role === "landlord" ? "landlord" : "manager";
  const balances = useQuery<Balance[]>({ queryKey: ["/api/balances"] });
  const settlements = useQuery<SettlementRow[]>({ queryKey: ["/api/settlements"], enabled: owner });
  const invoices = useQuery<InvoiceRow[]>({ queryKey: ["/api/fee-invoices"], enabled: owner });
  const [form, setForm] = useState<{ counterpartyId: string; paidBy: "manager" | "landlord"; amount: string; paidOn: string; reference: string } | null>(null);
  const record = useFinanceAction({ success: "Payment recorded", onSuccess: () => setForm(null) });
  const decide = useFinanceAction({ success: "Answer saved" });
  const invoice = useFinanceAction({ success: "Invoice issued", onSuccess: (row) => navigate(`/fee-invoices/${row.id}`) });
  // Positive means this user owes the other person.
  const iOwe = (row: Balance) => (me === "manager" ? Number(row.managerOwes) : -Number(row.managerOwes));

  return (
    <FinancePage title="Who owes whom" subtitle={me === "manager" ? "Balances with your landlords" : "Balances with your managers"} current="/balances">
      <QueryState query={balances} empty={!balances.data?.length && "Balances appear here once a property has both a landlord and a manager."}>
        <div className="space-y-4">
          {(balances.data ?? []).map((row) => {
            const owed = iOwe(row);
            return (
              <Card key={row.counterpartyId}><CardContent className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm text-slate-600">{row.managerOwes === null ? row.name : owed > 0 ? `${owner ? "You owe" : "The company owes"} ${row.name}` : owed < 0 && !owner ? `${row.name} owes the company` : owed < 0 ? `${row.name} owes you` : row.name}</p>
                    <p className={row.managerOwes === null ? "text-sm" : "text-2xl font-bold"}>{row.managerOwes === null ? "You don't see this balance, because it covers fees or other properties." : owed === 0 ? "Nothing owed" : naira(Math.abs(owed))}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {owner && <Button size="sm" onClick={() => setForm({ counterpartyId: row.counterpartyId, paidBy: owed >= 0 ? me : me === "manager" ? "landlord" : "manager", amount: owed ? String(Math.abs(owed)) : "", paidOn: lagosDate(), reference: "" })}>Record a payment</Button>}
                    {owner && me === "manager" && <Button size="sm" variant="outline" disabled={invoice.isPending} onClick={() => invoice.mutate({ url: "/api/fee-invoices", body: { landlordId: row.counterpartyId } })}>Issue fee invoice</Button>}
                    <Link href={`/statement?with=${row.counterpartyId}`} className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium">Statement</Link>
                  </div>
                </div>
                {Number(row.unassigned) !== 0 && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{naira(row.unassigned)} of rent was recorded before you agreed who receives it, so it isn't in this balance. If any of it is still owed, settle it between you.</p>}
                {form?.counterpartyId === row.counterpartyId && (
                  <form className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-2 lg:grid-cols-5 lg:items-end" onSubmit={(event) => { event.preventDefault(); record.mutate({ url: "/api/settlements", body: { ...form, reference: form.reference || undefined } }); }}>
                    <div><Label htmlFor="paid-by">Who paid?</Label><select id="paid-by" className={selectClass} value={form.paidBy} onChange={(event) => setForm({ ...form, paidBy: event.target.value as "manager" | "landlord" })}><option value={me}>I paid {row.name}</option><option value={me === "manager" ? "landlord" : "manager"}>{row.name} paid me</option></select></div>
                    <div><Label htmlFor="paid-amount">Amount (₦)</Label><Input id="paid-amount" type="number" min="0.01" step="0.01" required value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} /></div>
                    <div><Label htmlFor="paid-on">Date paid</Label><Input id="paid-on" type="date" required max={lagosDate()} value={form.paidOn} onChange={(event) => setForm({ ...form, paidOn: event.target.value })} /></div>
                    <div><Label htmlFor="paid-ref">Reference</Label><Input id="paid-ref" maxLength={200} value={form.reference} onChange={(event) => setForm({ ...form, reference: event.target.value })} /></div>
                    <Button type="submit" disabled={record.isPending}>{record.isPending ? "Saving…" : "Save"}</Button>
                    {form.paidBy === me && <p className="text-xs text-slate-600 sm:col-span-2 lg:col-span-5">{row.name} has to confirm this before the balance changes.</p>}
                  </form>
                )}
              </CardContent></Card>
            );
          })}
        </div>
      </QueryState>

      {owner && <><h2 className="mb-3 mt-8 font-semibold">Payments between you</h2>
      <QueryState query={settlements} empty={!settlements.data?.length && "No payments recorded yet."}>
        <Card><CardContent className="divide-y p-0">
          {(settlements.data ?? []).map((row) => (
            <div key={row.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1 basis-48"><p className="font-medium">{row.paidBy === me ? `You paid ${row.counterpartyName}` : `${row.counterpartyName} paid you`}</p><p className="text-sm text-slate-600">{showDate(row.paidOn)}{row.reference && ` · ${row.reference}`}</p></div>
              <strong>{naira(row.amount)}</strong>
              {row.awaitingMe ? (
                <div className="flex gap-2">
                  <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ url: `/api/settlements/${row.id}/decision`, body: { confirm: true } })}>I received it</Button>
                  <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ url: `/api/settlements/${row.id}/decision`, body: { confirm: false } })}>Not received</Button>
                </div>
              ) : <Badge variant="outline">{row.status === "pending" ? "Waiting for them" : row.status === "confirmed" ? "Confirmed" : "Not received"}</Badge>}
            </div>
          ))}
        </CardContent></Card>
      </QueryState>

      <h2 className="mb-3 mt-8 font-semibold">Fee invoices</h2>
      <QueryState query={invoices} empty={!invoices.data?.length && "No fee invoices yet."}>
        <Card><CardContent className="divide-y p-0">
          {(invoices.data ?? []).map((row) => (
            <Link key={row.id} href={`/fee-invoices/${row.id}`} className="flex items-center gap-3 p-4 hover:bg-slate-50">
              <div className="min-w-0 flex-1"><p className="font-medium">Invoice {row.number}</p><p className="text-sm text-slate-600">{row.counterpartyName} · {showDate(row.issuedOn)}</p></div><strong>{naira(row.total)}</strong>
            </Link>
          ))}
        </CardContent></Card>
      </QueryState></>}
    </FinancePage>
  );
}
