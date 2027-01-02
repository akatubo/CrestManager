import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "wouter";
import { Camera, ClipboardCheck, SearchX } from "lucide-react";
import { Photos } from "@/components/app/photos";
import { Confirm, Empty, Facts, Loaded, Page, Section, Status, type Question } from "@/components/app/ui";
import { RepairPanel, useRepairChange, type RepairTask } from "@/components/maintenance/repair-panels";
import { useFinanceAction } from "@/components/finance/shared";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { ageText, daysSince, money, showDate, showTime, words } from "@/lib/format";
import { PRIORITY, REPAIR_STATUS, isOpenRepair, useProperties, useRepairs, useTenants, type Repair } from "@/lib/records";
import type { Unit } from "@shared/schema";
import { unitName } from "@shared/places";

const costWaits = (row: Repair) => !!row.estimatedCost && Number(row.estimatedCost) > Number(row.approvedCost ?? 0);

/** What has happened so far, oldest first, and what is planned. */
function Timeline({ repair, reporter }: { repair: Repair; reporter: string }) {
  const who = repair.assigneeName ?? "someone";
  const events = ([
    [repair.createdAt, `Reported by ${reporter}`],
    [repair.assignedAt, `Assigned to ${who}`],
    [repair.costApprovedAt, `Landlord approved ${money(repair.approvedCost)}`],
    [repair.startedAt, "Work started"],
    [repair.completedAt, "Work finished", repair.completionNotes],
    [repair.closedAt, "Closed"],
  ] as [string | Date | null, string, (string | null)?][]).filter((row) => row[0]).sort((a, b) => +new Date(a[0]!) - +new Date(b[0]!));
  const planned = repair.status === "scheduled" && repair.scheduledDate;
  return (
    <ol className="relative ml-1.5 space-y-5 border-l-2 border-slate-200 pl-5">
      {events.map(([at, what, note]) => <li key={what} className="relative"><span aria-hidden className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full bg-primary ring-4 ring-card" />
        <p className="break-words font-medium">{what}</p><p className="text-sm text-muted-foreground">{showTime(at!)}</p>{note && <p className="mt-1 whitespace-pre-line break-words rounded-lg bg-slate-100 p-3 text-sm">{note}</p>}</li>)}
      {planned && <li className="relative"><span aria-hidden className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-primary bg-card ring-4 ring-card" /><p className="font-medium">Planned for {showTime(planned)}</p><p className="text-sm text-muted-foreground">{who} starts the work from their own screen.</p></li>}
    </ol>
  );
}

export default function RepairPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { can, confirms } = useAccess();
  const repairs = useRepairs(), properties = useProperties(), tenants = useTenants();
  const repair = repairs.data?.find((row) => row.id === id);
  const units = useQuery<Unit[]>({ queryKey: ["/api/properties", repair?.propertyId, "units"], enabled: !!repair });
  const [task, setTask] = useState<RepairTask | null>(null), [asking, setAsking] = useState<"close" | "approve" | null>(null);
  const change = useRepairChange(id!, () => setAsking(null));
  const approve = useFinanceAction({ success: "Cost approved. Work can start", quiet: true, onSuccess: () => setAsking(null) });

  const landlord = user?.role === "landlord", manages = landlord || can("maintenance");
  const property = properties.data?.find((row) => row.id === repair?.propertyId), unit = units.data?.find((row) => row.id === repair?.unitId);
  const place = property ? `${property.name}${unit ? `, ${unitName(unit.unitNumber)}` : ""}` : "";
  const tenant = tenants.data?.find((row) => row.id === repair?.requestedBy);
  const photos = Array.isArray(repair?.photos) ? (repair!.photos as unknown[]).filter((url): url is string => typeof url === "string") : [];

  const content = (row: Repair) => {
    const notStarted = row.status === "open" || row.status === "scheduled", waits = notStarted && costWaits(row);
    // One main thing to do next; the rest are quieter.
    const next = !manages ? null
      : landlord && waits ? <Button onClick={() => setAsking("approve")}>Approve {money(row.estimatedCost)}</Button>
      : notStarted && !row.assignedTo ? <Button onClick={() => setTask("assign")}>Assign</Button>
      : row.status === "open" ? <Button onClick={() => setTask("schedule")}>Set a date</Button>
      : row.status === "completed" ? <Button onClick={() => setAsking("close")}>Close repair</Button> : null;
    const question: Question | null = asking === "close" ? { title: "Close this repair?", body: "A closed repair can't be reopened. If something is still wrong, don't close it yet.", confirm: "Close repair", facts: [["Repair", row.title], ["At", place], !!row.assigneeName && ["Done by", row.assigneeName], !!row.actualCost && ["Cost", money(row.actualCost)]] }
      : asking === "approve" ? { title: `Approve ${money(row.estimatedCost)}?`, body: "Work can then start. This cost is yours to pay.", confirm: `Approve ${money(row.estimatedCost)}`, facts: [["Repair", row.title], ["At", place], ["Expected cost", money(row.estimatedCost)], Number(row.approvedCost) > 0 && ["Approved before", money(row.approvedCost)]] } : null;
    return <>
      <Section>
        <div className="flex flex-wrap gap-2"><Status tone={REPAIR_STATUS[row.status].tone}>{REPAIR_STATUS[row.status].label}</Status><Status tone={PRIORITY[row.priority].tone}>{PRIORITY[row.priority].label}</Status>{waits && <Status tone="due">Cost not approved</Status>}</div>
        <h2 className="mt-3 break-words text-xl font-semibold">{row.title}</h2>
        {place && <p className="mt-1 break-words text-muted-foreground"><Link className="font-medium text-primary underline-offset-4 hover:underline" href={`/properties/${row.propertyId}`}>{place}</Link>{row.location && ` · ${row.location}`}</p>}
        <p className="mt-3 max-w-prose whitespace-pre-line break-words">{row.description}</p>
        {waits && <p className="mt-4 rounded-lg bg-amber-100 p-3 text-sm text-amber-700">{landlord ? "Work can't start until you approve this cost." : row.costChecking ? "This estimate is waiting to be checked. Then the landlord approves it, and work can start." : "Waiting for the landlord to approve this cost. Work can't start yet."}</p>}
        {(next || (manages && notStarted)) && <div className="mt-5 flex flex-wrap gap-2 border-t pt-4">
          {next}
          {row.costChecking && !landlord && confirms(row.estimatedCost ?? 0) && <Button asChild variant="outline"><Link href="/checks"><ClipboardCheck aria-hidden />Check {money(row.estimatedCost)}</Link></Button>}
          {manages && notStarted && <>
            {landlord && waits && !row.assignedTo && <Button variant="outline" onClick={() => setTask("assign")}>Assign</Button>}
            {row.assignedTo && <Button variant="outline" onClick={() => setTask("assign")}>Change person</Button>}
            {row.status === "scheduled" && <Button variant="outline" onClick={() => setTask("schedule")}>Change date</Button>}
            <Button variant="outline" onClick={() => setTask("estimate")}>{row.estimatedCost ? "Change cost" : "Add cost"}</Button>
            <Button variant="outline" onClick={() => setTask("priority")}>Change priority</Button>
          </>}
        </div>}
      </Section>
      <div className="grid items-start gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <Section title="Photos">{photos.length ? <Photos urls={photos} of={row.title} /> : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Camera className="h-4 w-4" aria-hidden />No photos were sent with this request.</p>}</Section>
          <Section title="What has happened"><Timeline repair={row} reporter={tenant?.name ?? (row.requestedBy === user?.id ? "you" : row.bookingId ? "CrestManager, after a guest left" : "your side")} /></Section>
        </div>
        <div className="space-y-6">
          <Section title="Details" flush><Facts className="px-4" items={[
            isOpenRepair(row) && ["Waiting", ageText(row.createdAt)], ["Assigned to", row.assignedTo ? row.assigneeName ?? "Assigned" : "Nobody yet"],
            ["Kind", words(row.category)], ["Reported", showDate(row.createdAt)], !!row.completedAt && ["Finished in", daysSince(row.createdAt) - daysSince(row.completedAt) < 1 ? "the same day" : `${daysSince(row.createdAt) - daysSince(row.completedAt)} days`],
            !!tenant && ["Tenant", <Link className="text-primary underline-offset-4 hover:underline" href={`/tenants/${tenant.id}`}>{tenant.name}</Link>],
          ]} /></Section>
          <Section title="Cost" flush><Facts className="px-4" items={[["Estimate", row.estimatedCost ? money(row.estimatedCost) : "Not set"], ["Approved by landlord", Number(row.approvedCost) > 0 ? money(row.approvedCost) : row.estimatedCost ? "Not yet" : "Not needed"], ["Actual cost", row.actualCost ? money(row.actualCost) : "Not recorded"]]} /></Section>
        </div>
      </div>
      <RepairPanel repair={row} task={task} onClose={() => setTask(null)} asLandlord={landlord} />
      <Confirm question={question} pending={change.isPending || approve.isPending} error={change.error ?? approve.error} onClose={() => { setAsking(null); change.reset(); approve.reset(); }}
        run={() => asking === "close" ? change.mutate({ body: { status: "closed" }, said: "Repair closed" }) : approve.mutate({ url: `/api/maintenance/${row.id}/approve-cost`, body: { amount: row.estimatedCost } })} />
    </>;
  };

  return (
    <div className="app-container">
      <Header title="Repair" showBack />
      <Page>{repairs.isLoading || repairs.isError ? <Section flush><Loaded queries={[repairs]} what="this repair" rows={5}>{null}</Loaded></Section>
        : repair ? content(repair) : <Section flush><Empty icon={SearchX} title="Repair not found" action={<Button asChild variant="outline"><Link href="/maintenance">See all repairs</Link></Button>}>It may have been removed, or belong to a property you can't open.</Empty></Section>}</Page>
    </div>
  );
}
