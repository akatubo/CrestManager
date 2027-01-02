import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { frequencyLabel, type RentFrequency } from "@shared/rent";
import { money, showDate } from "@/lib/format";
import type { RentRow } from "@/pages/rent-schedule";
import { CreditCard, Wrench, MessageCircle, FileText, ArrowRight, AlertCircle } from "lucide-react";
import { unitName } from "@shared/places";

const date = (value: unknown) => value ? showDate(String(value)) : "Not set";

export default function TenantDashboard() {
  const { user } = useAuth();
  const stats = useQuery<any>({ queryKey: ["/api/dashboard/stats"] });
  const payments = useQuery<any[]>({ queryKey: ["/api/payments"] });
  const requests = useQuery<any[]>({ queryKey: ["/api/maintenance"] });
  const schedule = useQuery<RentRow[]>({ queryKey: ["/api/rent-schedule"] });
  const nextDue = schedule.data?.find((row) => Number(row.remaining) > 0);
  const rentStatus = !schedule.data?.length ? null
    : nextDue && Number(nextDue.pending) > 0 ? "Payment being checked"
    : nextDue?.status === "overdue" ? "Overdue" : "Up to date";
  const lease = stats.data?.activeLease;
  const unit = stats.data?.unit;
  const loading = stats.isLoading || payments.isLoading || requests.isLoading;
  const failed = stats.isError || payments.isError || requests.isError;
  const refresh = () => { stats.refetch(); payments.refetch(); requests.refetch(); };
  return <div className="app-container">
    <Header title={`Hello, ${user?.name?.split(" ")[0] || "Tenant"}`} subtitle={unit?.unitNumber ? unitName(unit.unitNumber, true) : "Resident"} showNotifications bgColor="bg-tenant" />
    <main className="p-4 sm:p-6 pb-nav max-w-5xl mx-auto space-y-5">
      {failed && <Card className="border-red-200 bg-red-50"><CardContent className="p-4 flex items-center justify-between gap-3 text-sm text-red-800"><span className="flex items-center gap-2"><AlertCircle className="w-4 h-4" />Some information could not be loaded.</span><Button variant="outline" size="sm" onClick={refresh}>Try again</Button></CardContent></Card>}
      <section className="rounded-2xl bg-slate-900 text-slate-50 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2"><div><p className="text-xs uppercase tracking-[.18em] text-slate-300">Rent overview</p><h1 className="text-2xl font-semibold mt-2">{loading ? "Loading your account…" : money(lease?.rentAmount ?? unit?.rentAmount)}</h1><p className="text-sm text-slate-300 mt-1">Rent per {frequencyLabel[(lease?.rentFrequency ?? "monthly") as RentFrequency]}{nextDue ? ` · ${nextDue.status === "overdue" ? "overdue since" : "next due"} ${showDate(nextDue.dueDate)}` : schedule.data?.length ? " · nothing due" : ""}</p></div>{rentStatus && <Badge className={`shrink-0 ${rentStatus === "Up to date" ? "bg-green-100 text-green-700" : rentStatus === "Overdue" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>{rentStatus}</Badge>}</div>
        <Button asChild className="mt-5 bg-white text-slate-900 hover:bg-slate-100"><Link href="/pay-rent">Make a payment <ArrowRight className="ml-2 w-4 h-4" /></Link></Button>
      </section>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[["Submit repair","Report an issue","/submit-maintenance",Wrench],["Messages","Contact management","/tenant/messages",MessageCircle],["Payments","View receipts","/tenant/payments",CreditCard],["Lease","Your agreement","/tenant/lease",FileText]].map(([title, sub, href, Icon]: any) => <Link key={href} href={href} className="group"><Card className="h-full hover:border-slate-400 transition-colors"><CardContent className="p-4"><Icon className="w-5 h-5 text-slate-500 mb-5" /><p className="font-medium">{title}</p><p className="text-xs text-muted-foreground mt-1">{sub}</p></CardContent></Card></Link>)}
      </div>
      <Card><CardContent className="p-5"><div className="flex items-center justify-between mb-4"><div><h2 className="font-semibold">Repair activity</h2><p className="text-sm text-muted-foreground">Track what happens next</p></div><Link href="/submit-maintenance" className="inline-flex min-h-11 items-center px-2 text-sm font-semibold text-primary underline-offset-4 hover:underline">New request</Link></div>
        {requests.data?.length ? <div className="space-y-3">{requests.data.slice(0, 3).map((r: any) => <div key={r.id} className="flex items-center justify-between border-t pt-3"><div><p className="font-medium text-sm">{r.title}</p><p className="text-xs text-muted-foreground">{r.location || "Location not specified"} · updated {date(r.updatedAt || r.createdAt)}</p></div><Badge variant="outline">{String(r.status).replace("_"," ")}</Badge></div>)}</div> : <p className="text-sm text-muted-foreground py-5 text-center">No repair requests yet.</p>}
      </CardContent></Card>
      <Card><CardContent className="p-5 flex flex-wrap items-center justify-between gap-4"><div><h2 className="font-semibold">Your lease</h2><p className="text-sm text-muted-foreground">{unit ? unitName(unit.unitNumber, true) : "No unit is linked to your account yet"}</p></div><div className="flex gap-6 text-sm"><span><b>{date(unit?.leaseStart)}</b><small className="block text-muted-foreground">Start</small></span><span><b>{date(unit?.leaseEnd)}</b><small className="block text-muted-foreground">End</small></span></div><Button asChild variant="outline"><Link href="/tenant/lease">View lease</Link></Button></CardContent></Card>
    </main><BottomNavigation role="tenant" active="home" />
  </div>;
}