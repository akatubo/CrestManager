import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Building2, DoorOpen, FilePen, ReceiptText, ShieldCheck, Wallet, Wrench } from "lucide-react";
import { Activity } from "@/components/app/activity";
import { Block, FactStrip, Figure, isLet, MAX_BOARDS, MonthRent, Tasks, TasksLoading, UnitMap, useBoards, type Kind } from "@/components/app/overview";
import { RentTrend } from "@/components/app/trend";
import { Empty, Loaded, LoadError, Page, Section, TextLink } from "@/components/app/ui";
import { Updated } from "@/components/app/updated";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { count, daysSince, money, showDate, showMonth, thisMonth } from "@/lib/format";
import { isOpenRepair, overdueByLease, stillOwed, total, useProperties, useRent, useRepairs } from "@/lib/records";
import type { RenewalList } from "@/pages/renewals";
import { unitName } from "@shared/places";
import type { Expense, FinancialSummary } from "@shared/schema";

const SOON = 90;

export default function LandlordDashboard() {
  const { user } = useAuth(), [month, setMonth] = useState(thisMonth());
  const properties = useProperties(), rent = useRent(), repairs = useRepairs();
  const summary = useQuery<FinancialSummary>({ queryKey: ["/api/financial-summary"] }), expenses = useQuery<Expense[]>({ queryKey: ["/api/expenses"] }), renewals = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const places = properties.data ?? [], figures = summary.data, nameOf = (id: string) => places.find((row) => row.id === id)?.name ?? "";
  const costs = (repairs.data ?? []).filter((row) => (row.status === "open" || row.status === "scheduled") && Number(row.estimatedCost ?? 0) > Number(row.approvedCost ?? 0));
  const spending = (expenses.data ?? []).filter((row) => row.status === "pending" && !row.isDemo), leases = (renewals.data?.leases ?? []).filter((row) => row.renewal?.status === "pending");
  const debts = overdueByLease(rent.data ?? []), owing = total(debts.flat(), stillOwed), debtors = new Set(debts.map(([row]) => row.tenantId)).size;
  const open = (repairs.data ?? []).filter(isOpenRepair), urgent = open.filter((row) => row.priority === "high").length;
  const ending = (renewals.data?.leases ?? []).filter((row) => row.daysLeft <= SOON && !row.ending && !["pending", "approved"].includes(row.renewal?.status ?? ""));
  const boards = useBoards({ properties: places, rent: rent.data, repairs: repairs.data, ending });
  const all = places.length <= MAX_BOARDS, units = boards.flatMap((board) => board.units), held = units.filter((unit) => unit.look === "held").length;
  const unitTotal = all ? units.length : figures?.occupancy?.totalUnits ?? 0, letTotal = all ? units.filter(isLet).length : figures?.occupancy?.occupiedUnits ?? 0, counted = all ? !boards.some((board) => board.loading || board.failed) && !!properties.data : !!figures;

  const where = (row: { propertyName: string; unitNumber: string }) => `${row.propertyName}, ${unitName(row.unitNumber)}`, review = { label: "Review", short: "Review" };
  const kinds: Kind[] = [
    { all: "repair costs", href: "/maintenance", tasks: costs.map((row) => ({ key: row.id, icon: Wrench, urgent: row.priority === "high", title: `${row.title}: ${money(row.estimatedCost)}`, detail: `${nameOf(row.propertyId)}. Work can't start until you approve.`, ...review, about: `Review the cost of ${row.title}`, go: `/maintenance/${row.id}` })) },
    { all: "expenses", href: "/financials?show=expenses", tasks: spending.map((row) => ({ key: row.id, icon: ReceiptText, title: `${row.description}: ${money(row.amount)}`, detail: `${nameOf(row.propertyId)}. ${showDate(row.expenseDate)}`, ...review, about: `Review ${row.description}`, go: "/financials?show=expenses" })) },
    { all: "renewals", href: "/renewals", tasks: leases.map((row) => ({ key: row.leaseId, icon: FilePen, title: `Renew ${row.tenantName} at ${money(row.renewal!.rentAmount)}`, detail: `${where(row)}. Lease ends ${showDate(row.endDate)}`, ...review, about: `Review ${row.tenantName}'s renewal`, go: `/renewals/${row.renewal!.id}` })) },
  ];
  const decisions = costs.length + spending.length + leases.length, asks = [repairs, expenses, renewals], broken = asks.filter((query) => query.isError);
  const behind: Kind = { all: "who owe rent", href: "/rent-schedule", tasks: debts.map((rows) => ({ key: rows[0].leaseId, icon: Wallet, urgent: true, title: `${rows[0].tenantName} owes ${money(total(rows, stillOwed))}`, detail: `${where(rows[0])}. ${count(daysSince(rows[0].dueDate), "day")} late`, label: "View tenant", short: "View", about: `View ${rows[0].tenantName}`, go: `/tenants/${rows[0].tenantId}` })) };
  const trend = (className: string) => rent.data && <RentTrend rows={rent.data} month={month} className={className} />;
  return (
    <div className="app-container">
      <Header title="Overview" subtitle={user?.name} action={<Updated className="hidden lg:flex" />} />
      <Page className="space-y-7">{properties.data?.length === 0 ? <Section flush><Empty icon={Building2} title="Add your first property" action={<Button asChild><Link href="/add-property">Add property</Link></Button>}>Then invite the manager who looks after it.</Empty></Section> : <>
        <Updated className="-my-2 justify-end lg:hidden" />
        <div className="grid gap-x-11 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
          <div className="flex min-w-0 flex-col justify-between gap-5">
            {summary.isError ? <LoadError queries={[summary]} what="your income" /> : <Figure label={`Received in ${showMonth(thisMonth()).split(" ")[0]}`} amount={figures?.totals.collectedRent}>{money(figures?.totals.netOperatingIncome)} left after costs. <TextLink href="/landlord/reports" className="lg:!min-h-0">Full report</TextLink></Figure>}
            {rent.isError ? <LoadError queries={[rent]} what="rent" /> : rent.data && <MonthRent month={month} onMonth={setMonth} rows={rent.data}>
              <p className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 border-t pt-3">{owing ? <><span><span className="font-semibold text-red-700">{money(owing)} overdue</span> <span className="text-sm text-muted-foreground">from {count(debtors, "tenant")}</span></span><TextLink href="/rent-schedule" className="lg:!min-h-0">All rent</TextLink></> : <span className="text-muted-foreground">Nobody owes rent.</span>}</p>
            </MonthRent>}
          </div>
          {trend("hidden md:flex")}
        </div>

        <FactStrip items={[
          { icon: Wrench, number: repairs.data && open.length, one: "open repair", many: "open repairs", note: urgent ? `${urgent} urgent` : "None urgent", href: "/maintenance" },
          { icon: FilePen, number: renewals.data && ending.length, one: "lease ending", many: "leases ending", note: `Within ${SOON} days`, href: "/renewals" },
          { icon: DoorOpen, number: counted ? unitTotal - letTotal - (all ? held : 0) : undefined, one: "empty unit", many: "empty units", note: held ? `${held} held for ${held === 1 ? "an applicant" : "applicants"}` : `Of ${count(unitTotal, "unit")}`, href: "/properties" },
        ]} />

        <div className="grid items-start gap-x-11 gap-y-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-8">
            <Block title="Needs your decision" note={decisions > 1 ? `${decisions} things` : undefined}>
              {broken.length > 0 && <LoadError queries={broken} what="everything waiting for you" />}
              {asks.some((query) => query.isLoading) ? <TasksLoading /> : decisions ? <Tasks kinds={kinds} /> : !broken.length && <Empty title="Nothing needs your decision">Repair costs, expenses and renewals your manager sends you show here.</Empty>}
            </Block>
            {debts.length > 0 && <Block title="Behind on rent" note={`${money(owing)} overdue`}><Tasks kinds={[behind]} /></Block>}
          </div>
          <div className="min-w-0 space-y-8">
            <Block title="Your properties" note={counted && unitTotal > 0 ? `${letTotal} of ${unitTotal} units let` : undefined}><Loaded queries={[properties]} what="your properties"><UnitMap boards={boards} total={places.length} note={(property) => { const row = figures?.properties.find((item) => item.propertyId === property.id); return row && `${money(row.netOperatingIncome)} after costs`; }} /></Loaded></Block>
            {trend("md:hidden")}
            <Block title="Recent activity"><Loaded queries={[summary]} what="recent activity">{figures?.recentActivity.length ? <div className="[&_li]:px-0"><Activity items={figures.recentActivity.slice(0, 5)} /></div> : <Empty title="Nothing recorded yet" />}</Loaded></Block>
          </div>
        </div>
        <p className="text-sm"><Link href="/kyc-review" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline"><ShieldCheck className="h-4 w-4" aria-hidden />Check people's ID</Link></p>
      </>}</Page>
    </div>
  );
}
