import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FinancePage, QueryState, naira, selectClass, showDate, useFinanceAction } from "@/components/finance/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAccess } from "@/hooks/use-auth";

export type RentRow = {
  key: string; instalmentId: string | null; leaseId: string; tenantId: string; tenantName: string; propertyName: string; unitId: string; unitNumber: string;
  dueDate: string; period: string; amount: string; paid: string; pending: string; remaining: string; status: "paid" | "overdue" | "part_paid" | "due" | "cancelled";
};
const LABEL: Record<RentRow["status"], string> = { paid: "Paid", overdue: "Overdue", part_paid: "Part paid", due: "Due", cancelled: "Lease ended" };
const TONE: Record<RentRow["status"], string> = { paid: "bg-emerald-100 text-emerald-900", overdue: "bg-red-100 text-red-900", part_paid: "bg-amber-100 text-amber-900", due: "bg-slate-100 text-slate-800", cancelled: "bg-slate-100 text-slate-600" };
const FILTERS = [["overdue", "Overdue"], ["upcoming", "Coming up"], ["paid", "Paid"], ["all", "All"]] as const;

function RecordPayment({ row, done }: { row: RentRow; done: () => void }) {
  const room = Math.max(0, Number(row.remaining) - Number(row.pending));
  const [amount, setAmount] = useState(String(room));
  const [paymentMethod, setMethod] = useState("bank_transfer");
  const [reference, setReference] = useState("");
  const record = useFinanceAction({ success: (result) => (result?.status === "pending" ? "Saved. It counts once it has been checked" : "Payment recorded"), onSuccess: done });
  return (
    <form className="mt-4 grid gap-3 border-t pt-4 sm:grid-cols-4 sm:items-end" onSubmit={(event) => {
      event.preventDefault();
      record.mutate({ url: "/api/payments", body: {
        ...(row.instalmentId ? { instalmentId: row.instalmentId } : { leaseId: row.leaseId, unitId: row.unitId, tenantId: row.tenantId, period: row.period }),
        amount, paymentMethod, reference, status: "completed",
      } });
    }}>
      <div><Label htmlFor={`amount-${row.key}`}>Amount received (₦)</Label><Input id={`amount-${row.key}`} type="number" min="0.01" step="0.01" max={row.instalmentId ? room : undefined} required value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
      <div><Label htmlFor={`method-${row.key}`}>Method</Label><select id={`method-${row.key}`} className={selectClass} value={paymentMethod} onChange={(event) => setMethod(event.target.value)}><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="other">Other</option></select></div>
      <div><Label htmlFor={`ref-${row.key}`}>Reference</Label><Input id={`ref-${row.key}`} value={reference} onChange={(event) => setReference(event.target.value)} /></div>
      <Button type="submit" disabled={record.isPending}>{record.isPending ? "Saving…" : "Save payment"}</Button>
    </form>
  );
}

export default function RentSchedule() {
  const { can } = useAccess();
  const schedule = useQuery<RentRow[]>({ queryKey: ["/api/rent-schedule"] });
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("overdue");
  const [open, setOpen] = useState<string | null>(null);
  const rows = schedule.data ?? [];
  const groups = {
    overdue: rows.filter((row) => row.status === "overdue"),
    upcoming: rows.filter((row) => row.status === "due" || row.status === "part_paid"),
    paid: rows.filter((row) => row.status === "paid"),
    all: rows,
  };
  const shown = groups[filter];
  const total = (items: RentRow[]) => items.reduce((sum, row) => sum + Number(row.remaining), 0);
  return (
    <FinancePage title="Rent due" subtitle="Schedules and arrears" current="/rent-schedule">
      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <Card><CardContent className="p-5"><p className="text-sm text-slate-600">Overdue</p><p className="mt-1 text-2xl font-bold text-red-800">{schedule.data ? naira(total(groups.overdue)) : "—"}</p></CardContent></Card>
        <Card><CardContent className="p-5"><p className="text-sm text-slate-600">Still to come on current leases</p><p className="mt-1 text-2xl font-bold">{schedule.data ? naira(total(groups.upcoming)) : "—"}</p></CardContent></Card>
      </div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Show">
        {FILTERS.map(([id, label]) => <Button key={id} size="sm" variant={filter === id ? "default" : "outline"} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label} ({groups[id].length})</Button>)}
      </div>
      <QueryState query={schedule} empty={!shown.length && (filter === "overdue" ? "No rent is overdue." : "Nothing to show here.")}>
        <div className="space-y-3">
          {shown.map((row) => (
            <Card key={row.key}><CardContent className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium">{row.tenantName}</p>
                  <p className="text-sm text-slate-600">{row.propertyName}, unit {row.unitNumber} · due {showDate(row.dueDate)}</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{naira(row.amount)}</p>
                  {Number(row.paid) > 0 && row.status !== "paid" && <p className="text-xs text-slate-600">{naira(row.remaining)} left</p>}
                  {Number(row.pending) > 0 && <p className="text-xs text-amber-800">{naira(row.pending)} waiting for approval</p>}
                </div>
                <Badge className={`${TONE[row.status]} hover:${TONE[row.status]}`}>{LABEL[row.status]}</Badge>
                {can("record_money") && Number(row.remaining) > Number(row.pending) && (row.instalmentId || Number(row.paid) === 0) && (
                  <Button size="sm" variant="outline" aria-expanded={open === row.key} onClick={() => setOpen(open === row.key ? null : row.key)}>{open === row.key ? "Close" : "Record payment"}</Button>
                )}
              </div>
              {open === row.key && <RecordPayment row={row} done={() => setOpen(null)} />}
            </CardContent></Card>
          ))}
        </div>
      </QueryState>
    </FinancePage>
  );
}
