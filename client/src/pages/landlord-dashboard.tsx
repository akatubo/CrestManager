import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ArrowUpRight,
  Building2,
  ChevronRight,
  CircleDollarSign,
  FileText,
  LayoutDashboard,
  Percent,
  ShieldCheck,
  WalletCards,
} from "lucide-react";
import type { Property, Payment } from "@shared/schema";

const money = (value: number) => `₦${Math.round(value).toLocaleString("en-NG")}`;

export default function LandlordDashboard() {
  const { user } = useAuth();
  const { data: stats } = useQuery<any>({ queryKey: ["/api/dashboard/stats"] });
  const { data: properties = [], isLoading } = useQuery<Property[]>({ queryKey: ["/api/properties"] });
  const { data: payments = [] } = useQuery<Payment[]>({ queryKey: ["/api/payments"] });

  const completedPayments = payments.filter((payment) => payment.status === "completed");
  const pendingPayments = payments.filter((payment) => payment.status === "pending");
  const totalCollected = completedPayments.reduce((sum, payment) => sum + Number(payment.amount), 0);
  const pendingAmount = pendingPayments.reduce((sum, payment) => sum + Number(payment.amount), 0);
  const currentMonth = new Date().getMonth();
  const currentYear = new Date().getFullYear();
  const monthCollected = completedPayments
    .filter((payment) => {
      const date = new Date(payment.paymentDate);
      return date.getMonth() === currentMonth && date.getFullYear() === currentYear;
    })
    .reduce((sum, payment) => sum + Number(payment.amount), 0);

  return (
    <div className="app-container">
      <Header title={`Welcome back, ${user?.name?.split(" ")[0] || "Owner"}`} subtitle="Portfolio overview" showNotifications bgColor="bg-landlord" />
      <main className="mx-auto max-w-7xl px-4 py-6 pb-24 md:px-8 md:py-8 md:pb-2">
        <section className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700"><LayoutDashboard className="h-3.5 w-3.5" /> Owner control centre</div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 md:text-3xl">See how your portfolio is performing.</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">Monitor occupancy, collections, and property activity from one calm, decision-ready view.</p>
          </div>
          <div className="flex gap-2"><Link href="/properties"><Button variant="outline" className="border-slate-200 bg-white"><Building2 className="mr-2 h-4 w-4" /> Properties</Button></Link><Link href="/landlord/reports"><Button className="bg-slate-950 text-white hover:bg-slate-800">Open reports <ArrowUpRight className="ml-2 h-4 w-4" /></Button></Link></div>
        </section>

        <section className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Properties", value: stats?.totalProperties ?? properties.length, note: "owned properties", icon: Building2, color: "text-violet-600", bg: "bg-violet-50" },
            { label: "Occupancy", value: `${stats?.occupancyRate ?? 0}%`, note: `${stats?.occupiedUnits ?? 0} occupied units`, icon: Percent, color: "text-emerald-600", bg: "bg-emerald-50" },
            { label: "Collected this month", value: money(monthCollected), note: payments.length ? "completed payments" : "No payments recorded", icon: CircleDollarSign, color: "text-blue-600", bg: "bg-blue-50" },
            { label: "Awaiting payment", value: money(pendingAmount), note: pendingPayments.length ? `${pendingPayments.length} pending records` : "Nothing pending", icon: WalletCards, color: pendingPayments.length ? "text-amber-600" : "text-slate-600", bg: pendingPayments.length ? "bg-amber-50" : "bg-slate-100" },
          ].map((metric) => { const Icon = metric.icon; return <Card key={metric.label} className="dashboard-card"><CardContent className="p-5"><div className={`mb-5 inline-flex rounded-xl p-2.5 ${metric.bg}`}><Icon className={`h-5 w-5 ${metric.color}`} /></div><p className="text-2xl font-bold tracking-tight text-slate-950">{metric.value}</p><p className="mt-1 text-sm font-medium text-slate-700">{metric.label}</p><p className="mt-1 text-xs text-slate-500">{metric.note}</p></CardContent></Card>; })}
        </section>

        <div className="dashboard-grid">
          <Card className="dashboard-card dashboard-span-8">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 md:px-6"><div><h3 className="font-semibold text-slate-950">Property portfolio</h3><p className="mt-1 text-xs text-slate-500">A high-level view of every owned property.</p></div><Link href="/properties" className="text-sm font-semibold text-violet-700">View all</Link></div>
            <CardContent className="p-5 md:p-6">
              {isLoading ? <div className="h-28 animate-pulse rounded-xl bg-slate-100" /> : properties.length === 0 ? <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center"><Building2 className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm text-slate-600">No properties have been added to your portfolio yet.</p></div> : <div className="space-y-3">{properties.slice(0, 5).map((property) => <Link key={property.id} href={`/properties/${property.id}`}><div className="group flex items-center gap-3 rounded-xl border border-slate-100 p-3 transition hover:border-violet-200 hover:bg-violet-50/40"><div className="rounded-lg bg-violet-50 p-2.5"><Building2 className="h-5 w-5 text-violet-600" /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{property.name}</p><p className="mt-1 truncate text-xs text-slate-500">{property.address} · {property.region}</p></div><Badge variant="outline" className="border-emerald-200 text-emerald-700">{property.status}</Badge><ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:text-violet-600" /></div></Link>)}</div>}
            </CardContent>
          </Card>

          <Card className="dashboard-card dashboard-span-4">
            <div className="border-b border-slate-100 px-5 py-4"><h3 className="font-semibold text-slate-950">Financial clarity</h3><p className="mt-1 text-xs text-slate-500">Only recorded payment activity is shown.</p></div>
            <CardContent className="space-y-4 p-5">
              <div className="rounded-xl bg-emerald-50 p-4"><div className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><ShieldCheck className="h-4 w-4" /> Recorded collections</div><p className="mt-2 text-2xl font-bold text-emerald-950">{money(totalCollected)}</p><p className="mt-1 text-xs text-emerald-700">{completedPayments.length} completed payment records</p></div>
              <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm font-semibold text-slate-700">Reporting coverage</p><p className="mt-2 text-sm leading-5 text-slate-500">{payments.length ? "Your dashboard reflects the payment records currently available in the platform." : "Payment records will appear here once collections are recorded."}</p></div>
              <Link href="/landlord/reports"><Button variant="outline" className="w-full border-violet-200 text-violet-700 hover:bg-violet-50"><FileText className="mr-2 h-4 w-4" /> Review reports</Button></Link>
            </CardContent>
          </Card>

          <Card className="dashboard-card dashboard-span-8">
            <CardContent className="flex flex-col items-start justify-between gap-4 p-5 md:flex-row md:items-center md:p-6"><div><p className="text-sm font-semibold text-slate-900">Stay ahead of the portfolio</p><p className="mt-1 text-sm text-slate-500">Use reports for deeper collection and occupancy analysis.</p></div><Link href="/landlord/reports"><Button className="bg-violet-600 text-white hover:bg-violet-700">View portfolio reports <ArrowUpRight className="ml-2 h-4 w-4" /></Button></Link></CardContent>
          </Card>
        </div>
      </main>
      <BottomNavigation role="landlord" active="dashboard" />
    </div>
  );
}