import { useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Building2, ChevronLeft, ChevronRight, ClipboardCheck, DoorOpen, FilePen, Plus, UserRoundSearch, Wallet, Wrench } from "lucide-react";
import { Empty, LinkRow, Loaded, LoadError, Page, PropertyFilter, RowsLoading, Section, Status, TextLink, type Tone } from "@/components/app/ui";
import { Glance, Item, Part, SHOWN } from "@/components/app/attention";
import { RentTrend } from "@/components/app/trend";
import { Activity } from "@/components/app/activity";
import { warmUp } from "@/components/app/page-loading";
import { Updated } from "@/components/app/updated";
import { Header } from "@/components/layout/header";
import { RecordPayment } from "@/components/payments/record-payment";
import { Button } from "@/components/ui/button";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { ageText, count, daysSince, money, rentText, shiftMonth, showDate, showMonth, thisMonth, words } from "@/lib/format";
import { byUrgency, canRecord, isOpenRepair, isReady, PRIORITY, rentState, stillOwed, total, useApplicants, useProperties, useRent, useRepairs, type HeldUnit, type RentRow } from "@/lib/records";
import type { RenewalList } from "@/pages/renewals";
import type { FinancialSummary } from "@shared/schema";
import { useEffect } from "react";

const SOON = 90;

export default function ManagerDashboard() {
  const { user } = useAuth();
  const access = useAccess(), { team, can, sees } = access;
  const [, go] = useLocation();
  const [property, setProperty] = useState(""), [month, setMonth] = useState(thisMonth()), [paying, setPaying] = useState<RentRow | "choose" | null>(null);
  const seesRent = opens(access, "/rent-schedule"), seesRepairs = opens(access, "/maintenance"), seesSummary = sees("rent", "income", "occupancy"), seesMoney = can("record_money", "confirm_money");
  const properties = useProperties(), rent = useRent(), repairs = useRepairs(), applicants = useApplicants();
  const renewals = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const checks = useQuery<unknown[]>({ queryKey: ["/api/checks"], enabled: seesMoney });
  const now = useQuery<FinancialSummary>({ queryKey: ["/api/financial-summary"], enabled: seesSummary });
  const chosen = useQuery<FinancialSummary>({ queryKey: [month === thisMonth() ? "/api/financial-summary" : `/api/financial-summary?period=${month}`], enabled: sees("income") });

  // Only properties with an empty unit are asked which units those are.
  const withVacancies = (now.data?.properties ?? []).filter((row) => (row.totalUnits ?? 0) > (row.occupiedUnits ?? 0) && row.propertyType !== "hotel");
  const units = useQueries({ queries: withVacancies.slice(0, 12).map((row) => ({ queryKey: ["/api/properties", row.propertyId, "units"] as const })) });

  useEffect(() => warmUp([() => import("./properties"), () => import("./tenants"), () => import("./rent-schedule"), () => import("./maintenance"), () => import("./repair"), () => import("./tenant"), () => import("./applicants"), () => import("./property-details")]), []);

  const name = properties.data?.find((row) => row.id === property)?.name;
  const here = <T extends { propertyId: string }>(rows: T[] | undefined) => (rows ?? []).filter((row) => !property || row.propertyId === property);
  const rents = here(rent.data);
  const overdue = rents.filter((row) => rentState(row).id === "overdue"), owing = total(overdue, stillOwed), debtors = new Set(overdue.map((row) => row.tenantId)).size;
  const open = here(repairs.data).filter(isOpenRepair).sort(byUrgency), urgent = open.filter((row) => row.priority === "high");
  const ending = (renewals.data?.leases ?? []).filter((row) => (!name || row.propertyName === name) && row.daysLeft <= SOON && !row.ending && !["pending", "approved"].includes(row.renewal?.status ?? ""));
  const vacant = withVacancies.slice(0, 12).flatMap((row, index) => property && row.propertyId !== property ? [] : ((units[index]?.data as HeldUnit[] | undefined) ?? []).filter((unit) => unit.status === "vacant" && unit.rentalType === "tenancy" && !unit.held).map((unit) => ({ unit, where: row.propertyName })));
  // Counted from the units themselves, so it matches the list below. Past twelve properties, from the totals.
  const empties = withVacancies.length <= 12 ? vacant.length : here(withVacancies).filter((row) => row.propertyType !== "shortlet_apartment").reduce((sum, row) => sum + row.totalUnits - row.occupiedUnits, 0);
  const applying = here(applicants.data).filter((row) => row.status === "submitted");
  const waiting = checks.data?.length ?? 0;

  const due = rents.filter((row) => row.period === month && row.status !== "cancelled");
  const expected = total(due, (row) => row.amount), left = total(due, (row) => row.remaining), paid = expected - left, rate = expected ? Math.round((paid / expected) * 100) : 0;
  const before = total(rents.filter((row) => row.period < month), (row) => row.remaining);
  const months = Array.from({ length: 6 }, (_, index) => shiftMonth(month, index - 5));
  const points = months.map((item) => { const rows = rents.filter((row) => row.period === item && row.status !== "cancelled"), all = total(rows, (row) => row.amount); return { month: item, due: all, paid: all - total(rows, (row) => row.remaining) }; });

  // Shortlets and hotels fill by the night, so they have their own pages.
  const places = here(now.data?.properties).filter((row) => (row.totalUnits ?? 0) > 0 && row.propertyType !== "hotel" && row.propertyType !== "shortlet_apartment");
  const allUnits = places.reduce((sum, row) => sum + row.totalUnits, 0), occupied = places.reduce((sum, row) => sum + row.occupiedUnits, 0);
  const income = property ? chosen.data?.properties.find((row) => row.propertyId === property) : chosen.data?.totals;
  const attention = [...(seesRent ? [rent] : []), ...(seesRepairs ? [repairs] : []), ...(opens(access, "/applicants") ? [applicants] : []), renewals];
  const nothing = !overdue.length && !urgent.length && !ending.length && !waiting && !applying.length && !vacant.length;
  const tenantName = (row: { tenantName: string; propertyName: string; unitNumber: string }) => `${row.propertyName}, unit ${row.unitNumber}`;
  const broken = attention.filter((query) => query.isError);

  const action = can("record_money") ? <Button onClick={() => setPaying("choose")}><Plus aria-hidden />Record payment</Button>
    : undefined;
  return (
    <div className="app-container">
      <Header title="Overview" subtitle={team?.companyName ?? user?.name} action={<span className="hidden sm:block">{action}</span>} />
      <Page>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><PropertyFilter properties={properties.data ?? []} value={property} onChange={setProperty} /><Updated className="ml-auto" /></div>

        {properties.data?.length === 0 && !team ? <Section flush><Empty icon={Building2} title="Add your first property" action={<Button asChild><Link href="/add-property">Add property</Link></Button>}>Then add its units and tenants, and this page will show what needs your attention.</Empty></Section> : <>
        <Glance items={[
          ...(seesRent ? [{ label: "Overdue rent", value: rent.data ? money(owing) : "—", note: rent.data ? (debtors ? `${count(debtors, "tenant")} owe${debtors === 1 ? "s" : ""}` : "Nobody owes") : "Not loaded", tone: (owing ? "bad" : rent.data ? "good" : "quiet") as Tone, href: "/rent-schedule" }] : []),
          ...(seesRepairs ? [{ label: "Open repairs", value: repairs.data ? String(open.length) : "—", note: repairs.data ? (urgent.length ? `${urgent.length} urgent` : "None urgent") : "Not loaded", tone: (urgent.length ? "bad" : open.length ? "due" : repairs.data ? "good" : "quiet") as Tone, href: "/maintenance" }] : []),
          { label: "Leases ending", value: renewals.data ? String(ending.length) : "—", note: renewals.data ? `Within ${SOON} days` : "Not loaded", tone: ending.length ? "due" : renewals.data ? "good" : "quiet", href: "/renewals" },
          ...(sees("occupancy") ? [{ label: "Empty units", value: now.data && !units.some((query) => query.isLoading) ? String(empties) : "—", note: now.data ? (empties ? "Ready for a tenant" : "All let") : "Not loaded", tone: "quiet" as Tone, href: "/properties" }] : []),
        ]} />

        <Section title="Needs attention" flush>
          {broken.length > 0 && <div className="border-b"><LoadError queries={broken} what="everything that needs attention" /></div>}
          {attention.some((query) => query.isLoading) ? <RowsLoading rows={4} /> : nothing && !broken.length ? <Empty title="Nothing needs you right now">No overdue rent, urgent repairs or leases ending soon.</Empty> : <>
            {waiting > 0 && !property && <ul><Item icon={ClipboardCheck} tone="due" title={`${count(waiting, "money entry", "money entries")} to check`} detail={waiting === 1 ? "It doesn't count until someone confirms it." : "They don't count until someone confirms them."}><Button asChild size="sm" variant="outline"><Link href="/checks">Check</Link></Button></Item></ul>}
            {overdue.length > 0 && <Part title="Overdue rent" number={overdue.length} all="See all overdue" href="/rent-schedule">{overdue.slice(0, SHOWN).map((row) => (
              <Item key={row.key} icon={Wallet} tone="bad" title={row.tenantName} detail={`${tenantName(row)} · ${count(daysSince(row.dueDate), "day")} late`} amount={money(stillOwed(row))}>
                {canRecord(row, access) ? <Button size="sm" variant="outline" aria-label={`Record payment from ${row.tenantName}`} onClick={() => setPaying(row)}>Record payment</Button> : <Button asChild size="sm" variant="outline"><Link href={`/tenants/${row.tenantId}`}>View tenant</Link></Button>}
              </Item>))}</Part>}
            {urgent.length > 0 && <Part title="Urgent repairs" number={urgent.length} all="See all repairs" href="/maintenance">{urgent.slice(0, SHOWN).map((row) => (
              <Item key={row.id} icon={Wrench} tone="bad" title={row.title} detail={`${properties.data?.find((item) => item.id === row.propertyId)?.name ?? "Property"} · ${daysSince(row.createdAt) < 1 ? "reported today" : `waiting ${ageText(row.createdAt)}`} · ${row.assignedTo ? row.assigneeName ?? "assigned" : "nobody assigned"}`}>
                <Button asChild size="sm" variant="outline"><Link href={`/maintenance/${row.id}`} aria-label={`${row.assignedTo ? "View" : "Assign"} ${row.title}`}>{row.assignedTo || !can("maintenance") ? "View" : "Assign"}</Link></Button>
              </Item>))}</Part>}
            {applying.length > 0 && <Part title="Applicants to check" number={applying.length} all="See all applicants" href="/applicants">{applying.slice(0, SHOWN).map((row) => (
              <Item key={row.id} icon={UserRoundSearch} tone="due" title={row.name} detail={`${row.propertyName}, unit ${row.unitNumber} · ${isReady(row) ? "checks done, ready to decide" : `sent ${ageText(row.submittedAt!) === "today" ? "today" : `${ageText(row.submittedAt!)} ago`}`}`}>
                <Button asChild size="sm" variant="outline"><Link href={`/applicants/${row.id}`} aria-label={`${isReady(row) && !team ? "Decide on" : "Check"} ${row.name}`}>{isReady(row) && !team ? "Decide" : "Check"}</Link></Button>
              </Item>))}</Part>}
            {ending.length > 0 && <Part title="Leases ending soon" number={ending.length} all="See all leases" href="/renewals">{ending.slice(0, SHOWN).map((row) => (
              <Item key={row.leaseId} icon={FilePen} tone="due" title={row.tenantName} detail={`${tenantName(row)} · ${row.daysLeft < 0 ? "ended" : "ends"} ${showDate(row.endDate)}${row.daysLeft >= 0 ? `, ${row.daysLeft ? `in ${count(row.daysLeft, "day")}` : "today"}` : ""}`}>
                <Button asChild size="sm" variant="outline"><Link href={can("leases") ? `/renewals/new/${row.leaseId}` : "/renewals"} aria-label={`${can("leases") ? "Renew" : "View"} ${row.tenantName}'s lease`}>{can("leases") ? "Renew" : "View"}</Link></Button>
              </Item>))}</Part>}
            {vacant.length > 0 && <Part title="Empty units" number={vacant.length} all="See properties" href="/properties">{vacant.slice(0, SHOWN).map(({ unit, where }) => (
              <Item key={unit.id} icon={DoorOpen} tone="quiet" title={`Unit ${unit.unitNumber}`} detail={`${where} · usually ${money(unit.rentAmount)}`}>
                <Button asChild size="sm" variant="outline"><Link href={can("leases") ? `/add-tenant?property=${unit.propertyId}&unit=${unit.id}` : `/properties/${unit.propertyId}`} aria-label={`${can("leases") ? "Add a tenant to" : "View"} unit ${unit.unitNumber}, ${where}`}>{can("leases") ? "Add tenant" : "View"}</Link></Button>
              </Item>))}</Part>}
          </>}
        </Section>

        {(seesRent || sees("income")) && <div className="grid gap-6 lg:grid-cols-2">
          <Section title={`Rent for ${showMonth(month)}`} action={<div className="-mr-2 flex"><Button size="icon" variant="ghost" aria-label={`Show ${showMonth(shiftMonth(month, -1))}`} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft aria-hidden /></Button><Button size="icon" variant="ghost" aria-label={`Show ${showMonth(shiftMonth(month, 1))}`} disabled={month >= shiftMonth(thisMonth(), 12)} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight aria-hidden /></Button></div>}>
            {seesRent && <Loaded queries={[rent]} what="rent" rows={2}>
              {expected > 0 ? <>
                <p className="font-display text-[28px] font-semibold tabular-nums leading-tight">{money(paid)}</p>
                <p className="text-sm text-muted-foreground">paid of <span className="tabular-nums">{money(expected)}</span> due this month</p>
                <div role="img" aria-label={`${rate}% collected`} className="my-4 h-3 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-primary" style={{ width: `${rate}%` }} /></div>
              </> : <p className="pb-3 text-sm text-muted-foreground">No rent falls due in {showMonth(month)}.</p>}
              <dl className="divide-y border-t text-sm">{([
                ...(expected > 0 ? [["Still to pay for this month", money(left)], ["Collection rate", `${rate}%`]] : []),
                ...(before > 0 ? [["Unpaid from earlier months", money(before)]] : []),
              ] as [string, string][]).map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}</dl>
            </Loaded>}
            {sees("income") && (chosen.isError ? <LoadError queries={[chosen]} what="income" /> : <dl className="divide-y border-t text-sm">
              <div className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">All income received this month</dt><dd className="font-semibold tabular-nums">{money(income?.collectedRent)}</dd></div>
              <div className="flex justify-between gap-4 pt-2.5"><dt className="text-muted-foreground">Left after expenses and repairs</dt><dd className="font-semibold tabular-nums">{money(income?.netOperatingIncome)}</dd></div>
            </dl>)}
          </Section>
          {seesRent && <Section title="Last six months" note="Rent by the month it was due"><Loaded queries={[rent]} what="the chart" rows={2}>{points.some((point) => point.due) ? <RentTrend points={points} /> : <Empty icon={Wallet} title="No rent due yet">This fills in as rent falls due.</Empty>}</Loaded></Section>}
        </div>}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          {sees("occupancy") && <Section title="Occupancy" flush action={<TextLink href="/properties">All properties</TextLink>} note={now.data && allUnits ? `${occupied} of ${count(allUnits, "unit")} let (${Math.round((occupied / allUnits) * 100)}%)` : undefined}>
            <Loaded queries={[now]} what="occupancy">{places.length ? <div className="divide-y">{places.slice(0, 6).map((row) => (
              <LinkRow key={row.propertyId} href={`/properties/${row.propertyId}`}><div className="flex items-center justify-between gap-3"><span className="min-w-0 break-words font-medium">{row.propertyName}</span><span className="shrink-0 text-sm tabular-nums text-muted-foreground">{row.occupiedUnits} of {row.totalUnits}</span></div>
                <div aria-hidden className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full bg-primary" style={{ width: `${(row.occupiedUnits / row.totalUnits) * 100}%` }} /></div></LinkRow>))}</div>
              : <Empty icon={DoorOpen} title="No units yet">Add units to a property to see how full it is.</Empty>}</Loaded></Section>}
          {seesSummary && !property && <Section title="Recent activity" flush><Loaded queries={[now]} what="recent activity">{now.data?.recentActivity.length ? <Activity items={now.data.recentActivity.slice(0, 6)} />
            : <Empty title="Nothing recorded yet">Payments, expenses and repairs will show here.</Empty>}</Loaded></Section>}
        </div>
        </>}
        {action && <div className="sm:hidden [&>button]:w-full">{action}</div>}
      </Page>
      <RecordPayment target={paying} onClose={() => setPaying(null)} />
    </div>
  );
}
