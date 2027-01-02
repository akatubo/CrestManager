import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { LinkRow, Section, Status, type Question } from "@/components/app/ui";
import { FinancePage, QueryState, useAsk } from "@/components/finance/shared";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/hooks/use-auth";
import { count, rentText, showDate } from "@/lib/format";
import type { RentFrequency } from "@shared/rent";
import { SOON_DAYS } from "@shared/renewal";
import { unitName } from "@shared/places";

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
  <p className="break-words font-semibold">{row.tenantName}</p>
  <p className="break-words text-sm text-muted-foreground">{row.propertyName}, {unitName(row.unitNumber)}</p>
</>;

/** One lease. `quiet` is for leases that need nothing yet. */
function LeaseRow({ row, quiet }: { row: EndingLease; quiet?: boolean }) {
  const canChange = useAccess().can("leases"), { ask, dialog } = useAsk();
  const open = isOpen(row), past = row.daysLeft < 0, status = row.renewal?.status;
  const facts = [["Tenant", row.tenantName], ["Unit", `${row.propertyName}, ${unitName(row.unitNumber)}`], [past ? "Lease ended" : "Lease ends", showDate(row.endDate)]] as Question["facts"];
  const mark = (ending: boolean) => ask(ending
    ? { title: "Not renewing this lease?", body: "The unit stays let until you confirm the tenant has left. You can change your mind before then.", confirm: "Not renewing", facts }
    : { title: "Allow this lease to be renewed again?", confirm: "Allow renewal", facts },
    { url: `/api/leases/${row.leaseId}/not-renewing`, body: { ending }, said: ending ? "Marked as not renewing" : "Lease is no longer marked as ending" });
  const leave = () => ask({ title: "Has the tenant left?", body: `${past ? "" : "This ends the lease today, so rent due after today is no longer charged. "}The unit becomes empty. Unpaid rent stays on record.`, confirm: "Yes, they have left", danger: true, facts },
    { method: "PATCH", url: `/api/leases/${row.leaseId}`, body: { status: past ? "expired" : "terminated" }, said: "Lease ended and unit freed" });
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56"><Who row={row} />
        {open && <p className="text-sm">{status === "pending" ? "Waiting for the landlord to approve" : `Renewed to ${showDate(row.renewal!.endDate)}. ${signedText(row.renewal!.signedBy)}.`}</p>}
        {row.renewal && !open && <p className="break-words text-sm text-muted-foreground">Last renewal {status === "rejected" ? "not approved" : "cancelled"}{row.renewal.reason && `: ${row.renewal.reason}`}</p>}
        {row.ending && <p className="text-sm">Not being renewed</p>}</div>
      <div className="flex w-full flex-col items-start gap-0.5 text-sm sm:block sm:w-52 sm:text-right">
        {quiet || open ? <p>{endText(row)}</p> : <Status tone={past ? "bad" : "due"}>{endText(row)}</Status>}
        <p className="tabular-nums text-muted-foreground sm:mt-0.5">{rentText(row.rentAmount, row.rentFrequency)}</p></div>
      <div className="flex w-full flex-wrap gap-2 empty:hidden lg:w-[236px] lg:justify-end">
        {open ? <Button asChild size="sm" variant="outline"><Link href={`/renewals/${row.renewal!.id}`} aria-label={`View ${row.tenantName}'s renewal`}>View renewal</Link></Button>
          : canChange && <Button asChild size="sm" variant={quiet || row.ending ? "ghost" : "outline"}><Link href={`/renewals/new/${row.leaseId}`} aria-label={`Renew ${row.tenantName}'s lease`}>{row.ending ? "Renew after all" : "Renew"}</Link></Button>}
        {canChange && !open && (row.ending ? <Button size="sm" variant="outline" aria-label={`${row.tenantName} has left`} onClick={leave}>Tenant has left</Button> : !quiet && <Button size="sm" variant="ghost" aria-label={`Not renewing ${row.tenantName}'s lease`} onClick={() => mark(true)}>Not renewing</Button>)}
        {canChange && !open && row.ending && <Button size="sm" variant="ghost" aria-label={`Undo not renewing ${row.tenantName}'s lease`} onClick={() => mark(false)}>Undo</Button>}
      </div>{dialog}
    </li>
  );
}

export default function Renewals() {
  const query = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const rows = query.data?.leases ?? [], history = query.data?.history ?? [];
  const soon = rows.filter((row) => !isOpen(row) && (row.daysLeft <= SOON_DAYS || row.ending));
  const undecided = soon.filter((row) => !row.ending).length;
  const groups = [
    ["Ending soon or ended", soon], ["Waiting for approval", rows.filter((row) => row.renewal?.status === "pending")],
    ["Renewed, not started yet", rows.filter((row) => row.renewal?.status === "approved")], ["Ending later", rows.filter((row) => !isOpen(row) && !soon.includes(row))],
  ] as const;
  return (
    <FinancePage title="Renewals" subtitle={query.data && (undecided ? `${count(undecided, "lease")} to decide on` : `Nothing ending in the next ${SOON_DAYS} days`)} current="/renewals">
      <QueryState query={query} empty={!rows.length && !history.length && "No leases with an end date yet."}>
        <div className="space-y-6">
          {groups.map(([title, list]) => list.length > 0 && <Section key={title} flush title={title} action={<span className="text-sm tabular-nums text-muted-foreground">{list.length}</span>}><ul className="divide-y">{list.map((row) => <LeaseRow key={row.leaseId} row={row} quiet={title === "Ending later"} />)}</ul></Section>)}
          {history.length > 0 && <Section flush title="Already renewed"><ul className="divide-y">{history.map((row) => <li key={row.id}><LinkRow href={`/renewals/${row.id}`}><Who row={row} /><p className="text-sm text-muted-foreground">{showDate(row.startDate)} to {showDate(row.endDate)} · {signedText(row.signedBy)}</p></LinkRow></li>)}</ul></Section>}
        </div>
      </QueryState>
    </FinancePage>
  );
}
