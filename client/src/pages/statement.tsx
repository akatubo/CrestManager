import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useSearch } from "wouter";
import { Printer } from "lucide-react";
import { FinancePage, QueryState, naira, selectClass, showDate } from "@/components/finance/shared";
import { Figures, Headline } from "@/components/app/figures";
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
const PrintButton = () => useAccess().downloads("landlords") && <Button variant="outline" className="print:hidden" onClick={() => window.print()}><Printer aria-hidden />Print or save as PDF</Button>;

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
              <div><h2 className="text-xl font-semibold">{landlord ? data.viewer : data.counterpartyName}: landlord statement</h2><p className="text-sm text-slate-600">{showDate(data.from)} to {showDate(data.to)}{data.counterpartyName && ` · Manager: ${landlord ? data.counterpartyName : data.viewer}`}</p></div>
              <Headline items={([["Income received", data.totals.income], ["Management fees", data.totals.fees], ["Expenses", data.totals.expenses]] as [string, string | null][]).filter(([, value]) => value !== null).map(([label, value]) => [label, naira(value!)] as const)} />
              <Figures title="By property" first="Property" rows={data.byProperty} rowKey={(row) => row.propertyId} name={(row) => row.propertyName} empty="Nothing recorded in these dates."
                columns={[{ label: "Income", show: (row) => naira(row.income) }, fees && { label: "Fees", show: (row) => naira(row.fees!) }, { label: "Expenses", show: (row) => naira(row.expenses) }, fees && { label: "Net", show: (row) => naira(row.net!), strong: true }]} />
              <Figures title="Every entry" first="Entry" rows={[...(data.whole ? [{ id: "opening", date: data.from, kind: "", description: "Opening balance", propertyName: null, amount: "", managerOwes: null, balance: data.opening }] : []), ...data.lines]} rowKey={(row) => row.id} empty="Nothing recorded in these dates."
                name={(row) => <>{row.kind && `${KIND[row.kind]} · `}<span className="font-normal">{row.description}</span><span className="block text-sm font-normal text-muted-foreground">{showDate(row.date)}{row.propertyName && ` · ${row.propertyName}`}</span></>}
                columns={[{ label: "Amount", show: (row) => row.amount && naira(row.amount) }, data.whole && { label: "Balance", show: (row) => position(row.balance) }]}
                foot={data.whole ? { name: <>Closing balance<span className="block text-sm font-normal text-muted-foreground">{showDate(data.to)}</span></>, values: [null, position(data.closing)] } : undefined} />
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
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold">Invoice {data.number}</h2><p className="text-sm text-slate-600">Issued {showDate(data.issuedOn)}</p></div><PrintButton /></div>
            <div className="grid gap-4 text-sm sm:grid-cols-2">{([["From", data.manager], ["To", data.landlord]] as const).map(([label, who]) => <div key={label}><p className="text-slate-600">{label}</p><p className="font-semibold">{who?.name}</p><p>{who?.email}</p></div>)}</div>
            <Figures first="Fee" rows={data.items} rowKey={(row) => row.id} name={(row) => <><span className="font-normal">{row.description}</span><span className="block text-sm font-normal text-muted-foreground">{showDate(row.date)}{row.propertyName && ` · ${row.propertyName}`}</span></>}
              columns={[{ label: "Amount", show: (row) => naira(row.amount) }]} foot={{ name: "Total", values: [naira(data.total)] }} />
            <p className="text-sm text-slate-600">These fees are already included in the balance between you. This invoice is a record of them, not an extra charge.</p>
          </CardContent></Card>
        )}
      </QueryState>
    </FinancePage>
  );
}
