import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useSearch } from "wouter";
import { Printer } from "lucide-react";
import { FinancePage, QueryState, naira, selectClass, showDate } from "@/components/finance/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { lagosDate } from "@shared/rent";

type Statement = {
  from: string; to: string; viewer: string; counterpartyName: string | null; whole: boolean; opening: string | null; closing: string | null;
  lines: { id: string; date: string; kind: string; description: string; propertyName: string | null; amount: string; managerOwes: string | null; balance: string | null }[];
  totals: Record<"income" | "heldByManager" | "heldByLandlord" | "unassigned" | "expenses", string> & { fees: string | null };
  byProperty: { propertyId: string; propertyName: string; income: string; fees: string | null; expenses: string; net: string | null }[];
};
type Invoice = { number: number; issuedOn: string; total: string; landlord?: { name: string; email: string }; manager?: { name: string; email: string }; items: { id: string; date: string; description: string; amount: string; propertyName: string | null }[] };

const KIND: Record<string, string> = { income: "Income", percent_fee: "Fee", fixed_fee: "Fee", expense: "Expense", settlement: "Payment", cleaning: "Cleaning", manager_cleaning: "Cleaning (manager)", deposit_kept: "Deposit kept" };
/** managerOwes is from the manager's side: positive means the manager owes. */
const position = (value: string | null) => (value === null ? "" : Number(value) > 0 ? `Manager owes ${naira(value)}` : Number(value) < 0 ? `Landlord owes ${naira(Math.abs(Number(value)))}` : "Nothing owed");
const PrintButton = () => useAccess().downloads("landlords") && <Button variant="outline" className="print:hidden" onClick={() => window.print()}><Printer className="mr-2 h-4 w-4" />Print or save as PDF</Button>;
const cell = "px-3 py-2 text-right whitespace-nowrap";

export default function StatementPage() {
  const { user } = useAuth();
  const landlord = user?.role === "landlord";
  const today = lagosDate();
  const [person, setPerson] = useState(new URLSearchParams(useSearch()).get("with") ?? "");
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const people = useQuery<{ id: string; name: string }[]>({ queryKey: ["/api/counterparties"] });
  const ready = !!from && !!to && from <= to && (landlord || !!person);
  const params = new URLSearchParams({ from, to, ...(person ? { counterpartyId: person } : {}) });
  const statement = useQuery<Statement>({ queryKey: [`/api/statement?${params}`], enabled: ready, staleTime: 0 });
  const data = statement.data, fees = data?.totals.fees !== null;
  return (
    <FinancePage title="Statement" subtitle="Income, fees, expenses and payments" current="/statement">
      <div className="mb-6 grid gap-3 sm:grid-cols-4 sm:items-end print:hidden">
        <div><Label htmlFor="with">{landlord ? "Manager" : "Landlord"}</Label>
          <select id="with" className={selectClass} value={person} onChange={(event) => setPerson(event.target.value)}>
            <option value="">{landlord ? "All my properties" : "Choose…"}</option>
            {(people.data ?? []).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
          </select></div>
        <div><Label htmlFor="from">From</Label><Input id="from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></div>
        <div><Label htmlFor="to">To</Label><Input id="to" type="date" value={to} onChange={(event) => setTo(event.target.value)} /></div>
        <PrintButton />
      </div>
      {!ready ? <p className="text-sm text-slate-600">{from > to ? "The end date must be on or after the start date." : "Choose a landlord to see their statement."}</p> : (
        <QueryState query={statement}>
          {data && (
            <div className="space-y-6">
              <div><h1 className="text-xl font-bold">{landlord ? data.viewer : data.counterpartyName}: landlord statement</h1><p className="text-sm text-slate-600">{showDate(data.from)} to {showDate(data.to)}{data.counterpartyName && ` · Manager: ${landlord ? data.counterpartyName : data.viewer}`}</p></div>
              <dl className="grid gap-3 sm:grid-cols-3">
                {([["Income received", data.totals.income], ["Management fees", data.totals.fees], ["Expenses", data.totals.expenses]] as [string, string | null][]).filter(([, value]) => value !== null).map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-4"><dt className="text-sm text-slate-600">{label}</dt><dd className="text-xl font-bold">{naira(value!)}</dd></div>)}
              </dl>
              <Card><CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <caption className="px-3 py-3 text-left font-semibold">By property</caption>
                  <thead className="border-y bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Property</th><th scope="col" className={cell}>Income</th>{fees && <th scope="col" className={cell}>Fees</th>}<th scope="col" className={cell}>Expenses</th>{fees && <th scope="col" className={cell}>Net</th>}</tr></thead>
                  <tbody className="divide-y">{data.byProperty.map((row) => <tr key={row.propertyId}><td className="px-3 py-2">{row.propertyName}</td><td className={cell}>{naira(row.income)}</td>{fees && <td className={cell}>{naira(row.fees!)}</td>}<td className={cell}>{naira(row.expenses)}</td>{fees && <td className={`${cell} font-semibold`}>{naira(row.net!)}</td>}</tr>)}
                    {!data.byProperty.length && <tr><td colSpan={5} className="px-3 py-4 text-slate-600">Nothing recorded in these dates.</td></tr>}</tbody>
                </table>
              </CardContent></Card>
              <Card><CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <caption className="px-3 py-3 text-left font-semibold">Every entry</caption>
                  <thead className="border-y bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Date</th><th scope="col" className="px-3 py-2 text-left">Details</th><th scope="col" className={cell}>Amount</th>{data.whole && <th scope="col" className={cell}>Balance</th>}</tr></thead>
                  <tbody className="divide-y">
                    {data.whole && <tr><td className="whitespace-nowrap px-3 py-2">{showDate(data.from)}</td><td className="px-3 py-2">Opening balance</td><td /><td className={cell}>{position(data.opening)}</td></tr>}
                    {data.lines.map((line) => <tr key={line.id}><td className="whitespace-nowrap px-3 py-2">{showDate(line.date)}</td><td className="min-w-48 px-3 py-2"><span className="font-medium">{KIND[line.kind]}</span> · {line.description}{line.propertyName && <span className="block text-xs text-slate-600">{line.propertyName}</span>}</td><td className={cell}>{naira(line.amount)}</td>{data.whole && <td className={cell}>{position(line.balance)}</td>}</tr>)}
                    {!data.whole && !data.lines.length && <tr><td colSpan={3} className="px-3 py-4 text-slate-600">Nothing recorded in these dates.</td></tr>}
                  </tbody>
                  {data.whole && <tfoot className="border-t font-semibold"><tr><td className="whitespace-nowrap px-3 py-3">{showDate(data.to)}</td><td className="px-3 py-3">Closing balance</td><td /><td className={cell}>{position(data.closing)}</td></tr></tfoot>}
                </table>
              </CardContent></Card>
              {!data.whole && <p className="text-sm text-slate-600">This covers only the properties you look after{!fees && " and leaves out fees"}, so it doesn't show a balance.</p>}
              {Number(data.totals.unassigned) !== 0 && <p className="text-sm text-slate-600">{naira(data.totals.unassigned)} of this income was recorded without agreed terms on who receives it, so it doesn't affect the balance.</p>}
            </div>
          )}
        </QueryState>
      )}
    </FinancePage>
  );
}

export function FeeInvoicePage() {
  const { id } = useParams();
  const query = useQuery<Invoice>({ queryKey: ["/api/fee-invoices", id] });
  const data = query.data;
  return (
    <FinancePage title="Fee invoice" subtitle="Management fees">
      <QueryState query={query}>
        {data && (
          <Card><CardContent className="space-y-6 p-6">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-xl font-bold">Invoice {data.number}</h1><p className="text-sm text-slate-600">Issued {showDate(data.issuedOn)}</p></div><PrintButton /></div>
            <div className="grid gap-4 text-sm sm:grid-cols-2">{([["From", data.manager], ["To", data.landlord]] as const).map(([label, who]) => <div key={label}><p className="text-slate-600">{label}</p><p className="font-semibold">{who?.name}</p><p>{who?.email}</p></div>)}</div>
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="border-y bg-slate-50"><tr><th scope="col" className="px-3 py-2 text-left">Date</th><th scope="col" className="px-3 py-2 text-left">Details</th><th scope="col" className={cell}>Amount</th></tr></thead>
              <tbody className="divide-y">{data.items.map((item) => <tr key={item.id}><td className="whitespace-nowrap px-3 py-2">{showDate(item.date)}</td><td className="px-3 py-2">{item.description}{item.propertyName && <span className="block text-xs text-slate-600">{item.propertyName}</span>}</td><td className={cell}>{naira(item.amount)}</td></tr>)}</tbody>
              <tfoot className="border-t font-bold"><tr><td colSpan={2} className="px-3 py-3">Total</td><td className={cell}>{naira(data.total)}</td></tr></tfoot>
            </table></div>
            <p className="text-sm text-slate-600">These fees are already included in the balance between you. This invoice is a record of them, not an extra charge.</p>
          </CardContent></Card>
        )}
      </QueryState>
    </FinancePage>
  );
}
