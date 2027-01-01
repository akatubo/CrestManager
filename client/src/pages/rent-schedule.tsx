import { useState } from "react";
import { Plus, SearchX, Wallet } from "lucide-react";
import { FinancePage } from "@/components/finance/shared";
import { Choices, Empty, Loaded, PropertyFilter, SearchBox, Section, selectClass } from "@/components/app/ui";
import { Updated } from "@/components/app/updated";
import { RecordPayment } from "@/components/payments/record-payment";
import { RentRows } from "@/components/payments/rent-rows";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/hooks/use-auth";
import { money, showMonth, thisMonth } from "@/lib/format";
import { rentState, stillOwed, total, useProperties, useRent, type RentRow } from "@/lib/records";

export type { RentRow } from "@/lib/records";
type Show = "overdue" | "partial" | "pending" | "due" | "paid" | "all";
const SHOWS: [Show, string][] = [["overdue", "Overdue"], ["partial", "Part paid"], ["pending", "Pending"], ["due", "Coming up"], ["paid", "Paid"], ["all", "All"]];
const fits = (row: RentRow, show: Show) => show === "all" || (show === "partial" ? Number(row.paid) > 0 && rentState(row).id !== "paid" && rentState(row).id !== "ended" : rentState(row).id === show);
const NOTHING: Record<Show, [string, string?]> = {
  overdue: ["No rent is overdue", "Everyone is up to date."], partial: ["No rent is part paid"], pending: ["No payment is waiting to be checked"],
  due: ["No rent is coming up", "It shows here once a tenant has a lease."], paid: ["No rent paid yet"], all: ["No rent to show yet", "Add a tenant with a lease, and their rent appears here."],
};

export default function RentSchedule() {
  const { can } = useAccess();
  const rent = useRent(), properties = useProperties();
  const [show, setShow] = useState<Show>("overdue"), [property, setProperty] = useState(""), [month, setMonth] = useState(""), [search, setSearch] = useState("");
  const [paying, setPaying] = useState<RentRow | "choose" | null>(null), [limit, setLimit] = useState(50);
  const text = search.trim().toLowerCase(), all = rent.data ?? [], filtered = !!(text || property || month);
  const rows = all.filter((row) => (!property || row.propertyId === property) && (!month || row.period === month) && (!text || `${row.tenantName} ${row.propertyName} ${row.unitNumber}`.toLowerCase().includes(text)));
  const sorted = (show: Show) => rows.filter((row) => fits(row, show)).sort((a, b) => (show === "paid" || show === "all" ? -1 : 1) * a.dueDate.localeCompare(b.dueDate));
  const list = sorted(show), owed = total(sorted("overdue"), stillOwed);
  const months = Array.from(new Set([...all.map((row) => row.period), thisMonth()])).sort().reverse();
  const sum = show === "paid" ? total(list, (row) => row.amount) : show === "pending" ? total(list, (row) => row.pending) : total(list.filter((row) => rentState(row).id !== "ended"), stillOwed);
  const change = (act: () => void) => { act(); setLimit(50); };
  return (
    <FinancePage title="Payments" subtitle={rent.data && (owed ? `${money(owed)} overdue${filtered ? " in this list" : ""}` : "Nothing overdue")} current="/rent-schedule"
      action={can("record_money") && <Button onClick={() => setPaying("choose")}><Plus aria-hidden /><span className="sm:hidden">Record</span><span className="hidden sm:inline">Record payment</span></Button>}>
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap gap-3"><SearchBox label="Search tenant or unit" value={search} onChange={(value) => change(() => setSearch(value))} /><PropertyFilter properties={properties.data ?? []} value={property} onChange={(value) => change(() => setProperty(value))} />
          <select aria-label="Month rent is due" className={`${selectClass} flex-1 basis-32 sm:!w-48 sm:flex-none`} value={month} onChange={(event) => change(() => setMonth(event.target.value))}><option value="">Any month</option>{months.map((item) => <option key={item} value={item}>{showMonth(item)}</option>)}</select></div>
        <Choices label="Show" value={show} onChange={(value) => change(() => setShow(value))} options={SHOWS.map(([id, label]) => [id, label, rent.data ? sorted(id).length : undefined] as const)} />
      </div>
      <Updated className="mb-1 justify-end" />
      <Section flush><Loaded queries={[rent]} what="rent" rows={5}>
        {list.length ? <><div className="flex justify-between gap-4 border-b bg-slate-50 px-4 py-2.5 text-sm"><span className="text-muted-foreground">{show === "paid" ? "Total paid" : show === "pending" ? "Total to check" : "Total left to pay"}</span><strong className="tabular-nums">{money(sum)}</strong></div>
          <RentRows rows={list.slice(0, limit)} onRecord={setPaying} />{list.length > limit && <div className="border-t p-3 text-center"><Button variant="ghost" onClick={() => setLimit(limit + 50)}>Show 50 more</Button></div>}</>
          : filtered ? <Empty icon={SearchX} title="No rent matches" action={<Button variant="outline" onClick={() => { setSearch(""); setProperty(""); setMonth(""); }}>Clear search and filters</Button>} />
          : <Empty icon={show === "overdue" || show === "pending" ? undefined : Wallet} title={NOTHING[show][0]}>{NOTHING[show][1]}</Empty>}
      </Loaded></Section>
      <RecordPayment target={paying} onClose={() => setPaying(null)} />
    </FinancePage>
  );
}
