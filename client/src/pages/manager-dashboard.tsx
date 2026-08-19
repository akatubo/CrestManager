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
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  ClipboardList,
  Plus,
  Sparkles,
  Users,
  Wrench,
  AlertTriangle,
  MapPin,
} from "lucide-react";
import type { Property, MaintenanceRequest, Payment } from "@shared/schema";

const formatMoney = (value: number) =>
  `₦${Math.round(value).toLocaleString("en-NG")}`;

export default function ManagerDashboard() {
  const { user } = useAuth();
  const { data: stats } = useQuery<any>({ queryKey: ["/api/dashboard/stats"] });
  const { data: properties = [], isLoading: propertiesLoading } = useQuery<Property[]>({
    queryKey: ["/api/properties"],
  });
  const { data: maintenanceRequests = [], isLoading: maintenanceLoading } =
    useQuery<MaintenanceRequest[]>({ queryKey: ["/api/maintenance"] });
  const { data: payments = [] } = useQuery<Payment[]>({ queryKey: ["/api/payments"] });
  const { data: notifications = [] } = useQuery<any[]>({
    queryKey: ["/api/notifications"],
  });

  const openRequests = maintenanceRequests.filter((request) => request.status !== "closed");
  const urgentRequests = openRequests.filter((request) => request.priority === "high");
  const completedRequests = maintenanceRequests.filter((request) => request.status === "closed");
  const receivedThisMonth = payments
    .filter((payment) => payment.status === "completed")
    .filter((payment) => {
      const date = new Date(payment.paymentDate);
      const now = new Date();
      return date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear();
    })
    .reduce((sum, payment) => sum + Number(payment.amount), 0);
  const unreadNotifications = notifications.filter((notification) => !notification.isRead).length;

  return (
    <div className="app-container">
      <Header
        title={`Good morning, ${user?.name?.split(" ")[0] || "Manager"}`}
        subtitle="Property operations"
        showNotifications
        bgColor="bg-manager"
        action={
          <Link href="/properties">
            <Button variant="ghost" size="sm" className="text-white hover:bg-white/20">
              <Plus className="mr-1.5 h-4 w-4" /> Add property
            </Button>
          </Link>
        }
      />

      <main className="mx-auto max-w-7xl px-4 py-6 pb-24 md:px-8 md:py-8 md:pb-2">
        <section className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <div>
            <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
              <Sparkles className="h-3.5 w-3.5" /> Today at a glance
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-950 md:text-3xl">
              Keep your portfolio moving.
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-500">
              A focused view of the requests, residents, and collections that need your attention.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/maintenance">
              <Button variant="outline" className="border-slate-200 bg-white">
                <ClipboardList className="mr-2 h-4 w-4" /> Work orders
              </Button>
            </Link>
            <Link href="/reports">
              <Button className="bg-slate-950 text-white hover:bg-slate-800">
                Reports <ArrowUpRight className="ml-2 h-4 w-4" />
              </Button>
            </Link>
          </div>
        </section>

        <section className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Properties", value: stats?.totalProperties ?? properties.length, detail: "in your portfolio", icon: Building2, color: "text-blue-600", bg: "bg-blue-50" },
            { label: "Occupied units", value: stats?.occupiedUnits ?? 0, detail: "currently occupied", icon: Users, color: "text-emerald-600", bg: "bg-emerald-50" },
            { label: "Open work orders", value: openRequests.length || stats?.pendingRequests || 0, detail: urgentRequests.length ? `${urgentRequests.length} need urgent action` : "nothing urgent", icon: Wrench, color: urgentRequests.length ? "text-amber-600" : "text-slate-600", bg: urgentRequests.length ? "bg-amber-50" : "bg-slate-100" },
            { label: "Collected this month", value: formatMoney(receivedThisMonth), detail: payments.length ? "from recorded payments" : "No payments recorded", icon: CircleDollarSign, color: "text-violet-600", bg: "bg-violet-50" },
          ].map((metric) => {
            const Icon = metric.icon;
            return (
              <Card key={metric.label} className="dashboard-card">
                <CardContent className="p-5">
                  <div className="flex items-start justify-between">
                    <div className={`rounded-xl p-2.5 ${metric.bg}`}><Icon className={`h-5 w-5 ${metric.color}`} /></div>
                    {metric.label === "Open work orders" && urgentRequests.length > 0 && <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100">Attention</Badge>}
                  </div>
                  <p className="mt-5 text-2xl font-bold tracking-tight text-slate-950">{metric.value}</p>
                  <p className="mt-1 text-sm font-medium text-slate-700">{metric.label}</p>
                  <p className="mt-1 text-xs text-slate-500">{metric.detail}</p>
                </CardContent>
              </Card>
            );
          })}
        </section>

        <div className="dashboard-grid">
          <Card className="dashboard-card dashboard-span-8">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 md:px-6">
              <div>
                <h3 className="font-semibold text-slate-950">Priority work orders</h3>
                <p className="mt-1 text-xs text-slate-500">Track requests from submission to completion.</p>
              </div>
              <Link href="/maintenance" className="text-sm font-semibold text-blue-700 hover:text-blue-800">View queue</Link>
            </div>
            <CardContent className="p-5 md:p-6">
              {maintenanceLoading ? (
                <div className="space-y-3">{[1, 2, 3].map((item) => <div key={item} className="h-16 animate-pulse rounded-xl bg-slate-100" />)}</div>
              ) : urgentRequests.length === 0 && openRequests.length === 0 ? (
                <div className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/50 p-8 text-center">
                  <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-600" />
                  <p className="mt-3 font-semibold text-slate-900">Your queue is clear</p>
                  <p className="mt-1 text-sm text-slate-500">No open maintenance requests need attention.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {openRequests.slice(0, 4).map((request) => (
                    <Link key={request.id} href="/maintenance">
                      <div className="group flex items-center gap-3 rounded-xl border border-slate-100 p-3 transition hover:border-blue-200 hover:bg-blue-50/40">
                        <div className={`rounded-lg p-2 ${request.priority === "high" ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-600"}`}><Wrench className="h-4 w-4" /></div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900">{request.title}</p>
                          <p className="mt-1 flex items-center gap-1 truncate text-xs text-slate-500"><MapPin className="h-3 w-3" /> {request.location || "Property location"} · {request.category}</p>
                        </div>
                        <Badge className={request.priority === "high" ? "bg-red-100 text-red-700 hover:bg-red-100" : "bg-slate-100 text-slate-600 hover:bg-slate-100"}>{request.priority}</Badge>
                        <ChevronRight className="h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-blue-600" />
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="dashboard-card dashboard-span-4">
            <div className="border-b border-slate-100 px-5 py-4">
              <h3 className="font-semibold text-slate-950">Next best actions</h3>
              <p className="mt-1 text-xs text-slate-500">Small steps that keep residents supported.</p>
            </div>
            <CardContent className="space-y-3 p-5">
              <Link href="/tenants" className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 transition hover:bg-blue-50">
                <div className="rounded-lg bg-white p-2 shadow-sm"><Users className="h-4 w-4 text-blue-600" /></div>
                <div className="flex-1"><p className="text-sm font-semibold text-slate-900">Review residents</p><p className="text-xs text-slate-500">Keep tenant records current</p></div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
              <Link href="/properties" className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 transition hover:bg-blue-50">
                <div className="rounded-lg bg-white p-2 shadow-sm"><Building2 className="h-4 w-4 text-blue-600" /></div>
                <div className="flex-1"><p className="text-sm font-semibold text-slate-900">Check availability</p><p className="text-xs text-slate-500">Manage units and properties</p></div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
              <Link href="/notifications" className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 transition hover:bg-blue-50">
                <div className="rounded-lg bg-white p-2 shadow-sm"><AlertTriangle className="h-4 w-4 text-amber-600" /></div>
                <div className="flex-1"><p className="text-sm font-semibold text-slate-900">Clear notifications</p><p className="text-xs text-slate-500">{unreadNotifications ? `${unreadNotifications} unread updates` : "You are all caught up"}</p></div>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
            </CardContent>
          </Card>

          <Card className="dashboard-card dashboard-span-8">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 md:px-6">
              <div><h3 className="font-semibold text-slate-950">Portfolio snapshot</h3><p className="mt-1 text-xs text-slate-500">Properties assigned to your management portfolio.</p></div>
              <Link href="/properties"><Button variant="ghost" size="sm" className="text-blue-700">View all</Button></Link>
            </div>
            <CardContent className="p-5 md:p-6">
              {propertiesLoading ? <div className="h-20 animate-pulse rounded-xl bg-slate-100" /> : properties.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center"><Building2 className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm text-slate-600">No properties have been assigned yet.</p></div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {properties.slice(0, 4).map((property) => <Link key={property.id} href={`/properties/${property.id}`}><div className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 transition hover:border-blue-200 hover:bg-blue-50/40"><div className="rounded-lg bg-blue-50 p-2.5"><Building2 className="h-5 w-5 text-blue-600" /></div><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{property.name}</p><p className="mt-1 flex items-center gap-1 truncate text-xs text-slate-500"><MapPin className="h-3 w-3" />{property.address}</p></div><Badge variant="outline" className="border-emerald-200 text-emerald-700">{property.status}</Badge></div></Link>)}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="dashboard-card dashboard-span-4">
            <CardContent className="p-5 md:p-6">
              <div className="flex items-start justify-between"><div><p className="text-sm font-semibold text-slate-700">Work completed</p><p className="mt-2 text-3xl font-bold tracking-tight text-slate-950">{completedRequests.length}</p></div><div className="rounded-xl bg-emerald-50 p-2.5"><CheckCircle2 className="h-5 w-5 text-emerald-600" /></div></div>
              <div className="mt-5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${maintenanceRequests.length ? Math.round((completedRequests.length / maintenanceRequests.length) * 100) : 0}%` }} /></div>
              <p className="mt-2 text-xs text-slate-500">Based on recorded maintenance requests</p>
            </CardContent>
          </Card>
        </div>
      </main>
      <BottomNavigation role="property_manager" active="dashboard" />
    </div>
  );
}