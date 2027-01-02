import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { opens } from "@/lib/access";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FinanceLinks } from "@/components/finance/shared";
import { Badge } from "@/components/ui/badge";
import { ArrowUpRight, Building2, CheckCircle2, ChevronRight, CircleDollarSign, ClipboardList, Users, UsersRound, UserRound, Wrench, AlertTriangle, Activity, ClipboardCheck, MessageCircle, WalletCards, ShieldCheck } from "lucide-react";
import type { Property, MaintenanceRequest } from "@shared/schema";

type FinancialSummary = {
  source: "persisted" | string;
  period: { start: string; end: string; label: string };
  previousPeriod?: { start: string; end: string; label: string };
  /** Nothing where a staff member's reports hide the figure. */
  totals: Record<"collectedRent" | "expectedRent" | "outstandingBalance" | "operatingExpenses" | "maintenanceCosts" | "netOperatingIncome", number | null>;
  previousTotals?: Partial<FinancialSummary["totals"]>;
  occupancy: { totalUnits: number; occupiedUnits: number; rate: number } | null;
  properties: Array<{ propertyId: string; propertyName: string; propertyType?: string; totalUnits: number | null; occupiedUnits: number | null; collectedRent: number | null }>;
  recentActivity: Array<{ id: number | string; type: string; title: string; description: string; amount?: number; date: string; isDemo: boolean }>;
};

const money = (value: number | null = 0) => value === null ? "—" : `₦${Math.round(Number(value)).toLocaleString("en-NG")}`;
const pct = (value = 0) => `${Number(value).toFixed(1)}%`;

export default function ManagerDashboard() {
  const { user } = useAuth();
  const access = useAccess(), { team, can, sees } = access;
  const seesRepairs = opens(access, "/maintenance"), seesMoney = can("record_money", "confirm_money");
  const stats = useQuery<any>({ queryKey: ["/api/dashboard/stats"] });
  const properties = useQuery<Property[]>({ queryKey: ["/api/properties"] });
  const maintenance = useQuery<MaintenanceRequest[]>({ queryKey: ["/api/maintenance"], enabled: seesRepairs });
  const notifications = useQuery<any[]>({ queryKey: ["/api/notifications"] });
  const financial = useQuery<FinancialSummary>({ queryKey: ["/api/financial-summary"], enabled: sees("rent", "income", "occupancy") });
  const checks = useQuery<unknown[]>({ queryKey: ["/api/checks"], enabled: seesMoney });
  const requests = maintenance.data ?? [];
  const open = requests.filter((r) => r.status !== "closed" && r.status !== "completed");
  const urgent = open.filter((r) => r.priority === "high");
  const summary = financial.data;
  const error = [properties, maintenance, financial].find((q) => q.isError);
  const unread = (notifications.data ?? []).filter((n) => !n.isRead).length;
  const recorded = summary?.source === "persisted";

  return <div className="app-container">
    <Header title={`Good morning, ${user?.name?.split(" ")[0] || "Manager"}`} subtitle={team?.companyName ?? "Operations cockpit"} showNotifications bgColor="bg-manager"
      action={<><Link href="/account" aria-label="Your account" className="inline-flex h-9 items-center rounded-md p-2 text-white hover:bg-white/20"><UserRound className="h-5 w-5" /></Link>{!team && <Link href="/properties" className="text-white"><Button variant="ghost" size="sm" className="text-white hover:bg-white/20"><Building2 className="h-4 w-4 sm:mr-1.5" /><span className="sr-only sm:not-sr-only">Add property</span></Button></Link>}</>} />
    <main className="mx-auto max-w-7xl px-4 py-6 pb-24 md:px-8 md:py-8 md:pb-2">
      <section className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div><div className="mb-2 inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700"><Activity className="h-3.5 w-3.5" /> Decision desk</div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-950 md:text-3xl">Keep the portfolio moving.</h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">A grounded view of service health, collections, and the next operational decision.</p></div>
        <div className="flex gap-2">{seesRepairs && <Link href="/maintenance"><Button variant="outline" className="border-slate-200 bg-white"><ClipboardList className="mr-2 h-4 w-4" /> Work orders</Button></Link>}<Link href="/reports"><Button className="bg-slate-950 text-white hover:bg-slate-800">Reports <ArrowUpRight className="ml-2 h-4 w-4" /></Button></Link></div>
      </section>
      {error && <div className="mb-5 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><span>Some live records could not be loaded. Financial figures remain limited to available persisted data.</span><Button variant="outline" size="sm" onClick={() => error.refetch()}>Retry</Button></div>}
      {summary && <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-slate-500"><Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">{recorded ? "Persisted records" : `Source: ${summary.source}`}</Badge><span>{summary.period.label}</span>{summary.occupancy && <><span>•</span><span>{summary.occupancy.occupiedUnits} of {summary.occupancy.totalUnits} units occupied</span></>}</div>}
      {!!checks.data?.length && <Link href="/checks" className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"><span className="flex items-center gap-2"><ClipboardCheck className="h-4 w-4 shrink-0" />{checks.data.length === 1 ? "1 money entry is" : `${checks.data.length} money entries are`} waiting to be checked</span><ChevronRight className="h-4 w-4 shrink-0" /></Link>}
      <section className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {([
          ["Properties", summary?.properties.length ?? stats.data?.totalProperties ?? properties.data?.length ?? "—", team ? "you look after" : "assigned portfolio", Building2, "text-blue-600 bg-blue-50", true],
          ["Occupancy", summary?.occupancy ? pct(summary.occupancy.rate) : "—", summary?.occupancy ? `${summary.occupancy.occupiedUnits} occupied units` : "Awaiting persisted coverage", Users, "text-emerald-600 bg-emerald-50", sees("occupancy")],
          ["Open work orders", maintenance.isLoading ? "…" : open.length, urgent.length ? `${urgent.length} high priority` : "No urgent queue", Wrench, urgent.length ? "text-amber-600 bg-amber-50" : "text-slate-600 bg-slate-100", seesRepairs],
          ["Income received", summary ? money(summary.totals.collectedRent) : "—", summary ? summary.period.label : "No summary loaded", CircleDollarSign, "text-blue-700 bg-blue-50", sees("income")],
          ["Net operating income", summary ? money(summary.totals.netOperatingIncome) : "—", summary ? "after operating expenses" : "No summary loaded", WalletCards, "text-violet-700 bg-violet-50", sees("income")],
        ] as const).filter((card) => card[5]).map(([label, value, note, Icon, tone]) => <Card key={label} className="dashboard-card"><CardContent className="p-5"><div className={`mb-5 inline-flex rounded-xl p-2.5 ${tone}`}><Icon className="h-5 w-5" /></div><p className="text-2xl font-bold tracking-tight text-slate-950">{value}</p><p className="mt-1 text-sm font-medium text-slate-700">{label}</p><p className="mt-1 text-xs text-slate-500">{note}</p></CardContent></Card>)}
      </section>
      <FinanceLinks />
      <div className="dashboard-grid">
        {seesRepairs && <Card className="dashboard-card dashboard-span-8"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h3 className="font-semibold text-slate-950">Priority work orders</h3><p className="mt-1 text-xs text-slate-500">Requests needing an operational decision.</p></div><Link href="/maintenance" className="text-sm font-semibold text-blue-700">View queue</Link></div><CardContent className="p-5">
          {maintenance.isLoading ? <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-100" />)}</div> : open.length === 0 ? <div className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/50 p-8 text-center"><CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" /><p className="mt-3 font-semibold">The queue is clear</p><p className="mt-1 text-sm text-slate-500">No open maintenance requests are recorded.</p></div> : <div className="space-y-3">{open.slice(0, 5).map((r) => <Link key={r.id} href="/maintenance" className="group flex items-center gap-3 rounded-xl border border-slate-100 p-3 transition hover:border-blue-200 hover:bg-blue-50/40"><div className={`rounded-lg p-2 ${r.priority === "high" ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-600"}`}><Wrench className="h-4 w-4" /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{r.title}</p><p className="mt-1 truncate text-xs text-slate-500">{r.location || "Property location"} · {r.category}</p></div><Badge className={r.priority === "high" ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600"}>{r.priority}</Badge><ChevronRight className="h-4 w-4 text-slate-300" /></Link>)}</div>}
        </CardContent></Card>}
        <Card className="dashboard-card dashboard-span-4"><div className="border-b border-slate-100 px-5 py-4"><h3 className="font-semibold">Next best actions</h3><p className="mt-1 text-xs text-slate-500">Keep records and residents moving.</p></div><CardContent className="space-y-3 p-5">{([
          ["/team", UsersRound, team ? "Assign officers" : "Your team", team ? "Choose who looks after your properties" : "Staff, portfolios and permissions", "text-blue-600"],
          ["/manager/messages", MessageCircle, "Messages", "Tenants, landlords and your team", "text-blue-600"],
          ["/tenants", Users, "Review residents", "Keep tenant records current", "text-blue-600"],
          ["/properties", Building2, "Check availability", "See units and properties", "text-blue-600"],
          ["/notifications", AlertTriangle, "Clear notifications", unread ? `${unread} unread updates` : "You are all caught up", "text-amber-600"],
          ["/kyc-review", ShieldCheck, "Verify accounts", "Review pending tenant and staff verifications", "text-emerald-600"],
        ] as const).filter(([href]) => opens(access, href)).map(([href, Icon, title, note, color]) => <Link key={href} href={href} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 transition hover:bg-blue-50"><Icon className={`h-4 w-4 ${color}`} /><div className="flex-1"><p className="text-sm font-semibold">{title}</p><p className="text-xs text-slate-500">{note}</p></div><ChevronRight className="h-4 w-4 text-slate-400" /></Link>)}</CardContent></Card>
        {sees("rent", "income", "occupancy") && <Card className="dashboard-card dashboard-span-8"><div className="flex items-center justify-between border-b border-slate-100 px-5 py-4"><div><h3 className="font-semibold">Portfolio snapshot</h3><p className="mt-1 text-xs text-slate-500">Persisted financial and occupancy coverage by property.</p></div><Link href="/properties" className="text-sm font-semibold text-blue-700">View all</Link></div><CardContent className="p-5">{financial.isLoading ? <div className="h-24 animate-pulse rounded-xl bg-slate-100" /> : summary?.properties.length ? <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-[repeat(2,minmax(0,1fr))]">{summary.properties.slice(0, 6).map((p) => <Link key={p.propertyId} href={`/properties/${p.propertyId}`} className="rounded-xl border border-slate-100 p-3 transition hover:border-blue-200 hover:bg-blue-50/40"><div className="flex items-center gap-3"><Building2 className="h-5 w-5 text-blue-600" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{p.propertyName}</p><p className="text-xs text-slate-500">{[p.totalUnits === null ? "" : `${p.occupiedUnits}/${p.totalUnits} occupied`, p.collectedRent === null ? "" : `${money(p.collectedRent)} collected`].filter(Boolean).join(" · ") || "Open to see its units"}</p></div><ChevronRight className="h-4 w-4 text-slate-300" /></div></Link>)}</div> : <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center"><Building2 className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm text-slate-600">No persisted property financial records are available.</p></div>}</CardContent></Card>}
        {sees("rent") && <Card className="dashboard-card dashboard-span-4"><CardContent className="p-5"><p className="text-sm font-semibold text-slate-700">Outstanding balance</p><p className="mt-2 text-3xl font-bold">{summary ? money(summary.totals.outstandingBalance) : "—"}</p><p className="mt-2 text-xs text-slate-500">{summary ? "Recorded balance for the selected period." : "Awaiting financial summary."}</p><Link href="/reports" className="mt-5 inline-flex items-center text-sm font-semibold text-blue-700">Inspect collections <ArrowUpRight className="ml-1 h-4 w-4" /></Link></CardContent></Card>}
      </div>
    </main><BottomNavigation role="property_manager" active="dashboard" />
  </div>;
}