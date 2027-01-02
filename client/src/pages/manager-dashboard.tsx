import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Building2, ClipboardCheck, DoorOpen, FilePen, Plus, UserRoundSearch, Wallet, Wrench } from "lucide-react";
import { Activity } from "@/components/app/activity";
import { Amounts, Block, FactStrip, Figure, isLet, MAX_BOARDS, MonthRent, Tasks, TasksLoading, UnitMap, useBoards, type Kind } from "@/components/app/overview";
import { warmUp } from "@/components/app/page-loading";
import { RentTrend } from "@/components/app/trend";
import { Empty, Loaded, LoadError, Page, PropertyFilter, Section } from "@/components/app/ui";
import { Updated } from "@/components/app/updated";
import { Header } from "@/components/layout/header";
import { RecordPayment } from "@/components/payments/record-payment";
import { Button } from "@/components/ui/button";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { ageText, count, daysSince, money, showDate, showMonth, thisMonth } from "@/lib/format";
import { byUrgency, canRecord, isOpenRepair, isReady, overdueByLease, rentState, stillOwed, total, useApplicants, useProperties, useRent, useRepairs, type RentRow } from "@/lib/records";
import type { RenewalList } from "@/pages/renewals";
import { unitName } from "@shared/places";
import type { FinancialSummary } from "@shared/schema";

const SOON = 90;

export default function ManagerDashboard() {
  const { user } = useAuth();
  const access = useAccess(), { team, can, sees } = access;
  const [property, setProperty] = useState(""), [month, setMonth] = useState(thisMonth()), [paying, setPaying] = useState<RentRow | "choose" | null>(null);
  const seesRent = opens(access, "/rent-schedule"), seesRepairs = opens(access, "/maintenance"), seesSummary = sees("rent", "income", "occupancy"), seesMoney = can("record_money", "confirm_money"), seesIncome = sees("income");
  const properties = useProperties(), rent = useRent(), repairs = useRepairs(), applicants = useApplicants();
  const renewals = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const checks = useQuery<unknown[]>({ queryKey: ["/api/checks"], enabled: seesMoney });
  const now = useQuery<FinancialSummary>({ queryKey: ["/api/financial-summary"], enabled: seesSummary });
  const chosen = useQuery<FinancialSummary>({ queryKey: [month === thisMonth() ? "/api/financial-summary" : `/api/financial-summary?period=${month}`], enabled: seesIncome });

  useEffect(() => warmUp([() => import("./properties"), () => import("./tenants"), () => import("./rent-schedule"), () => import("./maintenance"), () => import("./repair"), () => import("./tenant"), () => import("./applicants"), () => import("./property-details")]), []);

  const places = (properties.data ?? []).filter((row) => !property || row.id === property), name = places.length === 1 && property ? places[0].name : undefined;
  const here = <T extends { propertyId: string }>(rows: T[] | undefined) => (rows ?? []).filter((row) => !property || row.propertyId === property);
  const rents = here(rent.data), debts = overdueByLease(rents), owing = total(debts.flat(), stillOwed), debtors = new Set(debts.map(([row]) => row.tenantId)).size;
  const open = here(repairs.data).filter(isOpenRepair).sort(byUrgency), urgent = open.filter((row) => row.priority === "high");
  const ending = (renewals.data?.leases ?? []).filter((row) => (!name || row.propertyName === name) && row.daysLeft <= SOON && !row.ending && !["pending", "approved"].includes(row.renewal?.status ?? ""));
  const applying = here(applicants.data).filter((row) => row.status === "submitted"), waiting = property ? 0 : checks.data?.length ?? 0;

  const boards = useBoards({ properties: places, rent: rent.data, repairs: repairs.data, ending, enabled: seesSummary });
  const units = boards.flatMap((board) => board.units), held = units.filter((unit) => unit.look === "held").length;
  const vacant = boards.map((board) => ({ property: board.property, units: board.units.filter((unit) => unit.status === "vacant" && !unit.held) })).filter((row) => row.units.length);
  // Counted from the units themselves, so it matches the picture of them. With many properties, from the totals.
  const all = places.length <= MAX_BOARDS, lettable = here(now.data?.properties).filter((row) => row.propertyType === "tenancy_house");
  const sum = (key: "totalUnits" | "occupiedUnits") => lettable.reduce((to, row) => to + (row[key] ?? 0), 0);
  const unitTotal = all ? units.length : sum("totalUnits"), letTotal = all ? units.filter(isLet).length : sum("occupiedUnits");
  const empties = all ? vacant.reduce((to, row) => to + row.units.length, 0) : unitTotal - letTotal, counted = all ? !boards.some((board) => board.loading || board.failed) && !!properties.data : !!now.data;

  const income = property ? chosen.data?.properties.find((row) => row.propertyId === property) : chosen.data?.totals;
  const where = (row: { propertyName: string; unitNumber: string }) => `${row.propertyName}, ${unitName(row.unitNumber)}`;
  const kinds: Kind[] = [
    { all: "who owe rent", href: "/rent-schedule", tasks: debts.map((rows) => {
      const row = rows.find((item) => canRecord(item, access)), first = rows[0];
      return { key: first.leaseId, icon: Wallet, urgent: true, title: `${first.tenantName} owes ${money(total(rows, stillOwed))}`, detail: `${where(first)}. ${count(daysSince(first.dueDate), "day")} late${rows.length > 1 ? `, ${rows.length} payments` : ""}`,
        ...(row ? { label: "Record payment", short: "Record", about: `Record payment from ${first.tenantName}`, go: () => setPaying(row) } : { label: "View tenant", short: "View", about: `View ${first.tenantName}`, go: `/tenants/${first.tenantId}` }) };
    }) },
    { all: "urgent repairs", href: "/maintenance", tasks: urgent.map((row) => {
      const label = row.assignedTo || !can("maintenance") ? "View" : "Assign";
      return { key: row.id, icon: Wrench, urgent: true, title: row.title, detail: `${properties.data?.find((item) => item.id === row.propertyId)?.name ?? "Property"}. Urgent, ${row.assignedTo ? `given to ${row.assigneeName ?? "someone"}` : "nobody assigned"}, ${daysSince(row.createdAt) < 1 ? "reported today" : `waiting ${ageText(row.createdAt)}`}`, label, about: `${label} ${row.title}`, go: `/maintenance/${row.id}` };
    }) },
    { all: "", href: "/checks", tasks: waiting ? [{ key: "checks", icon: ClipboardCheck, title: `${count(waiting, "money entry", "money entries")} to check`, detail: waiting === 1 ? "It doesn't count until someone confirms it." : "They don't count until someone confirms them.", label: "Check", about: "Check money entries", go: "/checks" }] : [] },
    { all: "applicants", href: "/applicants", tasks: applying.map((row) => {
      const label = isReady(row) && !team ? "Decide" : "Check", sent = ageText(row.submittedAt!);
      return { key: row.id, icon: UserRoundSearch, title: `${row.name} has applied`, detail: `${where(row)}. ${isReady(row) ? "Checks done, ready to decide" : `Sent ${sent === "today" ? "today" : `${sent} ago`}`}`, label, about: `${label === "Decide" ? "Decide on" : "Check"} ${row.name}`, go: `/applicants/${row.id}` };
    }) },
    { all: "leases ending", href: "/renewals", tasks: ending.map((row) => {
      const label = can("leases") ? "Renew" : "View";
      return { key: row.leaseId, icon: FilePen, title: `${row.tenantName}'s lease ${row.daysLeft < 0 ? "ended" : "ends"} ${showDate(row.endDate)}`, detail: `${where(row)}${row.daysLeft < 0 ? "" : row.daysLeft ? `. ${count(row.daysLeft, "day")} left` : ". Ends today"}`, label, about: `${label} ${row.tenantName}'s lease`, go: can("leases") ? `/renewals/new/${row.leaseId}` : "/renewals" };
    }) },
    { all: "properties with empty units", href: "/properties", tasks: vacant.map(({ property: { id, name: at }, units: [first, ...rest] }) => {
      const names = [first, ...rest].slice(0, 3).map((unit) => unitName(unit.unitNumber)).join(", ");
      return { key: `empty ${id}`, icon: DoorOpen, title: rest.length ? `${rest.length + 1} empty units at ${at}` : `${unitName(first.unitNumber, true)} is empty`, detail: rest.length ? `${names.charAt(0).toUpperCase()}${names.slice(1)}${rest.length > 2 ? ` and ${rest.length - 2} more` : ""}` : `${at}. Usually ${money(first.rentAmount)}`,
        ...(can("leases") ? { label: "Add tenant", short: "Add", about: rest.length ? `Add a tenant at ${at}` : `Add a tenant to ${unitName(first.unitNumber)}, ${at}`, go: `/add-tenant?property=${id}${rest.length ? "" : `&unit=${first.id}`}` } : { label: "View", about: `View ${at}`, go: `/properties/${id}` }) };
    }) },
  ];
  const tasks = kinds.reduce((to, kind) => to + kind.tasks.length, 0);
  const attention = [...(seesRent ? [rent] : []), ...(seesRepairs ? [repairs] : []), ...(opens(access, "/applicants") ? [applicants] : []), ...(seesMoney ? [checks] : []), renewals], broken = attention.filter((query) => query.isError);

  const filter = <PropertyFilter properties={properties.data ?? []} value={property} onChange={setProperty} />;
  const record = can("record_money") && <Button onClick={() => setPaying("choose")}><Plus aria-hidden />Record payment</Button>;
  const trend = (className: string) => seesRent && rent.data && <RentTrend rows={rents} month={month} className={className} />;
  const amounts = seesIncome && (chosen.isError ? <LoadError queries={[chosen]} what="income" /> : <Amounts items={[[`Received in ${showMonth(month).split(" ")[0]}`, money(income?.collectedRent)], ["Left after costs", money(income?.netOperatingIncome)]]} />);
  return (
    <div className="app-container">
      <Header title="Overview" subtitle={team?.companyName ?? user?.name} action={<div className="hidden items-center gap-3 lg:flex [&_select]:!w-52"><Updated className="hidden xl:flex" />{filter}{record}</div>} />
      <Page className="space-y-7">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 xl:hidden"><div className="contents lg:hidden">{filter}</div><Updated className="ml-auto" /></div>

        {properties.data?.length === 0 && !team ? <Section flush><Empty icon={Building2} title="Add your first property" action={<Button asChild><Link href="/add-property">Add property</Link></Button>}>Then add its units and tenants, and this page will show what needs your attention.</Empty></Section> : <>
        {(seesRent || seesIncome) && <div className="grid gap-x-11 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="flex min-w-0 flex-col justify-between gap-5">
            {!seesRent ? null : rent.isError ? <LoadError queries={[rent]} what="rent" /> : <>
              <Figure label="Overdue rent" amount={rent.data && owing} bad={owing > 0}>{debtors ? <>{count(debtors, "tenant")} owe{debtors === 1 ? "s" : ""}. {debtors === 1 ? "It is" : "The oldest is"} {count(daysSince(debts[0][0].dueDate), "day")} late.</> : "Nobody owes rent."}</Figure>
              {rent.data && <MonthRent month={month} onMonth={setMonth} rows={rents}>{amounts}</MonthRent>}</>}
            {!seesRent && amounts}
          </div>
          {trend("hidden md:flex")}
        </div>}
        {record && <div className="lg:hidden [&>button]:h-12 [&>button]:w-full [&>button]:text-base">{record}</div>}

        <FactStrip items={[
          ...(seesRepairs ? [{ icon: Wrench, number: repairs.data && open.length, one: "open repair", many: "open repairs", note: urgent.length ? `${urgent.length} urgent` : "None urgent", href: "/maintenance" }] : []),
          { icon: FilePen, number: renewals.data && ending.length, one: "lease ending", many: "leases ending", note: `Within ${SOON} days`, href: "/renewals" },
          ...(sees("occupancy") ? [{ icon: DoorOpen, number: counted ? empties : undefined, one: "empty unit", many: "empty units", note: held ? `${held} held for ${held === 1 ? "an applicant" : "applicants"}` : empties ? "Ready for a tenant" : unitTotal ? "All let" : "No units yet", href: "/properties" }] : []),
        ]} />

        <div className="grid items-start gap-x-11 gap-y-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <Block title="To do" note={tasks > 1 ? `${tasks} things, most urgent first` : undefined}>
            {broken.length > 0 && <LoadError queries={broken} what="everything that needs attention" />}
            {attention.some((query) => query.isLoading) ? <TasksLoading /> : tasks ? <Tasks kinds={kinds} /> : !broken.length && <Empty title="Nothing needs you right now">No overdue rent, urgent repairs or leases ending soon.</Empty>}
          </Block>
          <div className="min-w-0 space-y-8">
            {sees("occupancy") && <Block title="Your units" note={counted && unitTotal > 0 ? `${letTotal} of ${unitTotal} let` : undefined}><Loaded queries={[properties]} what="your units">{places.length ? <UnitMap boards={boards} total={places.length} /> : <Empty icon={DoorOpen} title="No properties yet">{team ? `${team.companyName} hasn't given you any properties yet.` : undefined}</Empty>}</Loaded></Block>}
            {trend("md:hidden")}
            {seesSummary && !property && <Block title="Recent activity"><Loaded queries={[now]} what="recent activity">{now.data?.recentActivity.length ? <div className="[&_li]:px-0"><Activity items={now.data.recentActivity.slice(0, 5)} /></div>
              : <Empty title="Nothing recorded yet">Payments, expenses and repairs will show here.</Empty>}</Loaded></Block>}
          </div>
        </div>
        </>}
      </Page>
      <RecordPayment target={paying} onClose={() => setPaying(null)} />
    </div>
  );
}
