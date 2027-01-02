import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { FinancePage, QueryState, naira, showDate, useFinanceAction } from "@/components/finance/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useAccess } from "@/hooks/use-auth";
import { frequencyLabel, type RentFrequency } from "@shared/rent";
import { SOON_DAYS } from "@shared/renewal";

export type RenewalSummary = { id: string; status: "pending" | "approved" | "started" | "rejected" | "cancelled"; startDate: string; endDate: string; rentAmount: string; rentFrequency: RentFrequency; reason: string | null; signedBy: string[] };
type Names = { leaseId: string; tenantName: string; propertyName: string; unitNumber: string };
export type EndingLease = Names & {
  startDate: string; endDate: string; daysLeft: number; ending: boolean; rentAmount: string; rentFrequency: RentFrequency; depositAmount: string | null;
  landlordName: string; managerName: string | null; address: string; renewal: RenewalSummary | null;
};
export type RenewalList = { leases: EndingLease[]; history: (Names & RenewalSummary)[] };

export const signedText = (signedBy: string[]) => signedBy.length === 2 ? "Signed by both sides" : signedBy.length ? `Signed by the ${signedBy[0]} only` : "Not signed yet";
const isOpen = (row: EndingLease) => row.renewal?.status === "pending" || row.renewal?.status === "approved";
const endText = (row: EndingLease) => row.daysLeft < 0 ? `Ended ${showDate(row.endDate)}` : row.daysLeft === 0 ? "Ends today" : `Ends ${showDate(row.endDate)}, in ${row.daysLeft} day${row.daysLeft === 1 ? "" : "s"}`;

const Who = ({ row }: { row: Names }) => <>
  <p className="break-words font-medium">{row.tenantName}</p>
  <p className="break-words text-sm text-slate-600">{row.propertyName}, unit {row.unitNumber}</p>
</>;

function LeaseCard({ row }: { row: EndingLease }) {
  const [leaving, setLeaving] = useState(false);
  const canChange = useAccess().can("leases");
  const mark = useFinanceAction({ success: row.ending ? "Lease is no longer marked as ending" : "Marked as not renewing" });
  const leave = useFinanceAction({ success: "Lease ended and unit freed" });
  const open = isOpen(row);
  return (
    <Card><CardContent className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><Who row={row} /></div>
        <div className="text-sm sm:text-right">
          <p className={row.daysLeft < 0 ? "font-medium text-red-800" : row.daysLeft <= 30 ? "font-medium text-amber-800" : ""}>{endText(row)}</p>
          <p className="text-slate-600">{naira(row.rentAmount)} per {frequencyLabel[row.rentFrequency]}</p>
        </div>
      </div>
      {row.renewal && open && <p className="text-sm">{row.renewal.status === "pending" ? "Waiting for the landlord to approve" : `Renewed from ${showDate(row.renewal.startDate)} to ${showDate(row.renewal.endDate)}. ${signedText(row.renewal.signedBy)}.`}</p>}
      {row.renewal && !open && <p className="text-sm text-slate-600">Last renewal {row.renewal.status === "rejected" ? "not approved" : "cancelled"}{row.renewal.reason && `: ${row.renewal.reason}`}</p>}
      {row.ending && <p className="text-sm">Not being renewed. The unit stays occupied until you confirm the tenant has left.</p>}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {open ? <Button asChild size="sm"><Link href={`/renewals/${row.renewal!.id}`}>View renewal</Link></Button>
          : canChange && <Button asChild size="sm" variant={row.ending ? "outline" : "default"}><Link href={`/renewals/new/${row.leaseId}`}>{row.ending ? "Renew after all" : "Renew"}</Link></Button>}
        {canChange && !open && <Button size="sm" variant="outline" disabled={mark.isPending} onClick={() => mark.mutate({ url: `/api/leases/${row.leaseId}/not-renewing`, body: { ending: !row.ending } })}>{row.ending ? "Undo" : "Not renewing"}</Button>}
        {canChange && row.ending && !open && <Button size="sm" variant="outline" aria-expanded={leaving} onClick={() => setLeaving(!leaving)}>Tenant has left</Button>}
      </div>
      {leaving && row.ending && <div className="space-y-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
        <p>{row.daysLeft >= 0 ? "This ends the lease today, so rent due after today is no longer charged. " : ""}The unit becomes vacant. Unpaid rent stays on record.</p>
        <Button size="sm" disabled={leave.isPending} onClick={() => leave.mutate({ method: "PATCH", url: `/api/leases/${row.leaseId}`, body: { status: row.daysLeft < 0 ? "expired" : "terminated" } })}>Confirm the tenant has left</Button>
      </div>}
    </CardContent></Card>
  );
}

export default function Renewals() {
  const query = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const rows = query.data?.leases ?? [], history = query.data?.history ?? [];
  const soon = rows.filter((row) => !isOpen(row) && row.daysLeft <= SOON_DAYS);
  const groups = [
    ["Waiting for approval", rows.filter((row) => row.renewal?.status === "pending")],
    ["Ending soon or ended", soon],
    ["Renewed, not started yet", rows.filter((row) => row.renewal?.status === "approved")],
    ["Ending later", rows.filter((row) => !isOpen(row) && row.daysLeft > SOON_DAYS)],
  ] as const;
  return (
    <FinancePage title="Renewals" subtitle="Leases coming to an end" current="/renewals">
      <QueryState query={query} empty={!rows.length && !history.length && "No leases with an end date yet."}>
        <div className="space-y-7">
          {!soon.length && rows.length > 0 && <p className="text-sm text-slate-600">No lease needs attention in the next {SOON_DAYS} days.</p>}
          {groups.map(([title, list]) => list.length > 0 && (
            <section key={title} aria-label={title} className="space-y-3"><h2 className="font-semibold">{title} ({list.length})</h2>{list.map((row) => <LeaseCard key={row.leaseId} row={row} />)}</section>
          ))}
          {history.length > 0 && <section aria-label="Already renewed" className="space-y-3"><h2 className="font-semibold">Already renewed</h2>
            <Card><ul className="divide-y">{history.map((row) => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0"><Who row={row} /><p className="text-sm text-slate-600">{showDate(row.startDate)} to {showDate(row.endDate)} · {signedText(row.signedBy)}</p></div>
              <Button asChild size="sm" variant="outline"><Link href={`/renewals/${row.id}`}>View</Link></Button></li>)}</ul></Card></section>}
        </div>
      </QueryState>
    </FinancePage>
  );
}
