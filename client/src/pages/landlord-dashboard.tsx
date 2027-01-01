import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Building2, FilePen, ReceiptText, ShieldCheck, Wallet, Wrench } from "lucide-react";
import { Activity } from "@/components/app/activity";
import { Glance, Item, Part, SHOWN } from "@/components/app/attention";
import { Empty, LinkRow, Loaded, LoadError, Page, RowsLoading, Section, TextLink } from "@/components/app/ui";
import { Updated } from "@/components/app/updated";
import { Header } from "@/components/layout/header";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { count, daysSince, money, showDate } from "@/lib/format";
import { isOpenRepair, rentState, stillOwed, total, useProperties, useRent, useRepairs } from "@/lib/records";
import type { RenewalList } from "@/pages/renewals";
import type { Expense, FinancialSummary } from "@shared/schema";

export default function LandlordDashboard() {
  const { user } = useAuth();
  const properties = useProperties(), rent = useRent(), repairs = useRepairs();
  const summary = useQuery<FinancialSummary>({ queryKey: ["/api/financial-summary"] }), expenses = useQuery<Expense[]>({ queryKey: ["/api/expenses"] }), renewals = useQuery<RenewalList>({ queryKey: ["/api/renewals"] });
  const nameOf = (id: string) => properties.data?.find((row) => row.id === id)?.name ?? "";
  const costs = (repairs.data ?? []).filter((row) => (row.status === "open" || row.status === "scheduled") && Number(row.estimatedCost ?? 0) > Number(row.approvedCost ?? 0));
  const spending = (expenses.data ?? []).filter((row) => row.status === "pending" && !row.isDemo), leases = (renewals.data?.leases ?? []).filter((row) => row.renewal?.status === "pending");
  const overdue = (rent.data ?? []).filter((row) => rentState(row).id === "overdue"), open = (repairs.data ?? []).filter(isOpenRepair), behind = Array.from(new Set(overdue.map((row) => row.leaseId)), (lease) => overdue.filter((row) => row.leaseId === lease).sort((a, b) => a.dueDate.localeCompare(b.dueDate))), urgent = open.filter((row) => row.priority === "high").length;
  const figures = summary.data, asks = [repairs, expenses, renewals], broken = asks.filter((query) => query.isError), nothing = !costs.length && !spending.length && !leases.length;
  const units = figures?.occupancy?.totalUnits ?? 0, occupied = figures?.occupancy?.occupiedUnits ?? 0;
  const review = (href: string, label: string) => <Button asChild size="sm" variant="outline"><Link href={href} aria-label={label}>Review</Link></Button>;
  return (
    <div className="app-container">
      <Header title="Overview" subtitle={user?.name} />
      <Page>{properties.data?.length === 0 ? <Section flush><Empty icon={Building2} title="Add your first property" action={<Button asChild><Link href="/add-property">Add property</Link></Button>}>Then invite the manager who looks after it.</Empty></Section> : <>
        <Updated className="-my-2 justify-end" />
        <Glance items={[
          { label: "Income this month", value: figures ? money(figures.totals.collectedRent) : "—", note: figures ? `${money(figures.totals.netOperatingIncome)} after costs` : "Not loaded", tone: "info", href: "/landlord/reports" },
          { label: "Overdue rent", value: rent.data ? money(total(overdue, stillOwed)) : "—", note: rent.data ? (overdue.length ? count(new Set(overdue.map((row) => row.tenantId)).size, "tenant") : "Nobody owes") : "Not loaded", tone: overdue.length ? "bad" : rent.data ? "good" : "quiet", href: "/rent-schedule" },
          { label: "Open repairs", value: repairs.data ? String(open.length) : "—", note: repairs.data ? (urgent ? `${urgent} urgent` : "None urgent") : "Not loaded", tone: urgent ? "bad" : open.length ? "due" : repairs.data ? "good" : "quiet", href: "/maintenance" },
          { label: "Empty units", value: figures ? String(units - occupied) : "—", note: figures ? `of ${count(units, "unit")}` : "Not loaded", tone: "quiet", href: "/properties" },
        ]} />
        <Section title="Needs your decision" flush>
          {broken.length > 0 && <div className="border-b"><LoadError queries={broken} what="everything waiting for you" /></div>}
          {asks.some((query) => query.isLoading) ? <RowsLoading /> : nothing ? !broken.length && <Empty title="Nothing needs your decision">Repair costs, expenses and renewals your manager sends you show here.</Empty> : <>
            {costs.length > 0 && <Part title="Repair costs to approve" number={costs.length} all="See all repairs" href="/maintenance">{costs.slice(0, SHOWN).map((row) => <Item key={row.id} icon={Wrench} tone={row.priority === "high" ? "bad" : "due"} title={row.title} detail={`${nameOf(row.propertyId)}. Work can't start until you approve.`} amount={money(row.estimatedCost)}>{review(`/maintenance/${row.id}`, `Review the cost of ${row.title}`)}</Item>)}</Part>}
            {spending.length > 0 && <Part title="Expenses to approve" number={spending.length} all="See all expenses" href="/financials?show=expenses">{spending.slice(0, SHOWN).map((row) => <Item key={row.id} icon={ReceiptText} tone="due" title={row.description} detail={`${nameOf(row.propertyId)} · ${showDate(row.expenseDate)}`} amount={money(row.amount)}>{review("/financials?show=expenses", `Review ${row.description}`)}</Item>)}</Part>}
            {leases.length > 0 && <Part title="Renewals to approve" number={leases.length} all="See all renewals" href="/renewals">{leases.slice(0, SHOWN).map((row) => <Item key={row.leaseId} icon={FilePen} tone="due" title={row.tenantName} detail={`${row.propertyName}, unit ${row.unitNumber} · lease ends ${showDate(row.endDate)}`} amount={money(row.renewal!.rentAmount)}>{review(`/renewals/${row.renewal!.id}`, `Review ${row.tenantName}'s renewal`)}</Item>)}</Part>}
          </>}
        </Section>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Section title="Your properties" note={figures?.period.label} flush action={<TextLink href="/landlord/reports">Full report</TextLink>}><Loaded queries={[summary]} what="your properties">{figures?.properties.length ? <ul className="divide-y">{figures.properties.map((row) => <li key={row.propertyId}><LinkRow href={`/properties/${row.propertyId}`}><div className="flex items-center justify-between gap-4"><div className="min-w-0"><p className="break-words font-medium">{row.propertyName}</p><p className="text-sm tabular-nums text-muted-foreground">{row.totalUnits ? `${row.occupiedUnits} of ${row.totalUnits} let` : "No units"}</p></div><div className="text-right"><p className="font-semibold tabular-nums">{money(row.netOperatingIncome)}</p><p className="text-xs text-muted-foreground">after costs</p></div></div></LinkRow></li>)}</ul> : <Empty icon={Building2} title="Nothing to show yet" />}</Loaded></Section>
          <div className="space-y-6">
            {overdue.length > 0 && <Section title="Who is behind on rent" flush action={<TextLink href="/rent-schedule">All rent</TextLink>}><ul className="divide-y">{behind.slice(0, SHOWN).map((rows) => [rows[0], rows] as const).map(([row, rows]) => <Item key={row.key} icon={Wallet} tone="bad" title={row.tenantName} detail={`${row.propertyName}, unit ${row.unitNumber} · ${count(daysSince(row.dueDate), "day")} late`} amount={money(total(rows, stillOwed))}>{null}</Item>)}</ul></Section>}
            <Section title="Recent activity" flush><Loaded queries={[summary]} what="recent activity">{figures?.recentActivity.length ? <Activity items={figures.recentActivity.slice(0, 6)} /> : <Empty title="Nothing recorded yet" />}</Loaded></Section>
          </div>
        </div>
        <p className="text-sm"><Link href="/kyc-review" className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline-offset-4 hover:underline"><ShieldCheck className="h-4 w-4" aria-hidden />Check people's ID</Link></p>
      </>}</Page>
    </div>
  );
}
