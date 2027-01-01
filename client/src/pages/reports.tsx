import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { FinanceLinks } from "@/components/finance/shared";
import { opens } from "@/lib/access";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Download, FileText, BarChart3, Building2, Wrench, TrendingUp, TrendingDown } from "lucide-react";
import type { Property, MaintenanceRequest } from "@shared/schema";

type Summary = { source: string; period: { label: string }; previousTotals?: Record<string, number>; totals: Record<string, number>; occupancy: { totalUnits: number; occupiedUnits: number; rate: number } | null; properties: Array<Record<string, any>>; recentActivity: Array<Record<string, any>> };
const money = (v = 0) => `₦${Math.round(Number(v)).toLocaleString("en-NG")}`;
function exportCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (!rows.length) return;
  const keys = Object.keys(rows[0]);
  const csv = [keys.join(","), ...rows.map((row) => keys.map((key) => `"${String(row[key] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); link.download = filename; link.click(); URL.revokeObjectURL(link.href);
}
export default function Reports() {
  const { user } = useAuth();
  const access = useAccess(), { team, sees, downloads } = access;
  const seesRepairs = opens(access, "/maintenance"), seesSummary = sees("rent", "income", "occupancy");
  // The files hold rent, income and occupancy together, so they need all three.
  const canExport = downloads("rent", "income", "occupancy");
  const properties = useQuery<Property[]>({ queryKey: ["/api/properties"] });
  const maintenance = useQuery<MaintenanceRequest[]>({ queryKey: ["/api/maintenance"], enabled: seesRepairs });
  const summary = useQuery<Summary>({ queryKey: ["/api/financial-summary"], enabled: seesSummary });
  const s = summary.data; const open = (maintenance.data ?? []).filter((r) => r.status !== "closed" && r.status !== "completed").length; const prev = sees("income") ? s?.previousTotals?.netOperatingIncome : undefined; const change = prev && s ? ((s.totals.netOperatingIncome - prev) / Math.abs(prev)) * 100 : null;
  const propertyRows = s?.properties ?? [];
  const download = (kind: string) => {
    if (kind === "properties") exportCsv("cowrispro-property-performance.csv", propertyRows.map((p) => ({ property: p.propertyName, totalUnits: p.totalUnits, occupiedUnits: p.occupiedUnits, collectedRent: p.collectedRent, outstandingBalance: p.outstandingBalance, operatingExpenses: p.operatingExpenses, maintenanceCosts: p.maintenanceCosts, netOperatingIncome: p.netOperatingIncome })));
    else exportCsv("cowrispro-financial-summary.csv", s ? [{ period: s.period.label, collectedRent: s.totals.collectedRent, expectedRent: s.totals.expectedRent, outstandingBalance: s.totals.outstandingBalance, operatingExpenses: s.totals.operatingExpenses, maintenanceCosts: s.totals.maintenanceCosts, netOperatingIncome: s.totals.netOperatingIncome, occupancyRate: s.occupancy?.rate }] : []);
  };
  return <div className="app-container"><Header title="Reports & analytics" subtitle="Property operations" showBack bgColor="bg-manager" /><main className="mx-auto max-w-6xl px-4 py-6 pb-24 md:px-8 md:py-8 md:pb-2">
    <div className="mb-7 flex flex-col justify-between gap-4 md:flex-row md:items-end"><div><p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-blue-700">Manager brief</p><h1 className="text-3xl font-bold tracking-tight">The numbers behind the next decision.</h1><p className="mt-1 text-sm text-slate-500">Truthful summaries from persisted records, not modeled assumptions.</p></div><div className="flex flex-wrap gap-2">{opens(access, "/financials") && <Link href="/financials" className="inline-flex h-10 items-center rounded-md border border-input bg-background px-4 text-sm font-medium">Open financial desk</Link>}{canExport && <Button onClick={() => download("summary")} disabled={!s} className="bg-slate-950 text-white"><Download className="mr-2 h-4 w-4" /> Export summary CSV</Button>}</div></div>
    {team && <FinanceLinks />}
    {!seesSummary && <p className="mb-6 rounded-xl border bg-white p-5 text-sm text-slate-600">{team?.companyName} hasn't shared the summary figures with you. Anything else you can open is listed above.</p>}
    {summary.isError && <div className="mb-5 flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">Financial summary unavailable.<Button variant="outline" size="sm" onClick={() => summary.refetch()}>Retry</Button></div>}
    {s && <div className="mb-5 flex flex-wrap items-center gap-2 text-xs text-slate-500"><Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">{s.source === "persisted" ? "Persisted records" : `Source: ${s.source}`}</Badge><span>{s.period.label}</span>{s.occupancy && <><span>•</span><span>{s.occupancy.occupiedUnits} / {s.occupancy.totalUnits} occupied units</span></>}</div>}
    <section className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{([
      ["Income received", s ? money(s.totals.collectedRent) : "—", "recorded rent receipts", TrendingUp, sees("income")],
      ["Outstanding balance", s ? money(s.totals.outstandingBalance) : "—", "current recorded balance", FileText, sees("rent")],
      ["Operating expenses", s ? money(s.totals.operatingExpenses) : "—", "recorded operating costs", Wrench, sees("income")],
      ["Net operating income", s ? money(s.totals.netOperatingIncome) : "—", change === null ? "no prior comparison" : `${change >= 0 ? "+" : ""}${change.toFixed(1)}% vs prior period`, change !== null && change < 0 ? TrendingDown : TrendingUp, sees("income")],
    ] as const).filter((card) => card[4]).map(([label, value, note, Icon]) => <Card key={label} className="dashboard-card"><CardContent className="p-5"><Icon className="mb-5 h-5 w-5 text-blue-700" /><p className="text-2xl font-bold">{value}</p><p className="mt-1 text-sm font-medium text-slate-700">{label}</p><p className="mt-1 text-xs text-slate-500">{note}</p></CardContent></Card>)}</section>
    <div className="grid gap-5 lg:grid-cols-5">{canExport && <Card className="lg:col-span-3"><CardHeader><CardTitle>Available exports</CardTitle></CardHeader><CardContent className="space-y-3">{([
      ["Financial summary", "Rent, expenses, outstanding balance, NOI", "summary", FileText],
      ["Property performance", `${propertyRows.length} persisted property records`, "properties", BarChart3],
    ] as const).map(([title, note, kind, Icon]) => <div key={kind} className="flex items-center justify-between rounded-xl border border-slate-100 p-4"><div className="flex items-center gap-3"><Icon className="h-5 w-5 text-blue-700" /><div><p className="text-sm font-semibold">{title}</p><p className="text-xs text-slate-500">{note}</p></div></div><Button variant="outline" size="sm" onClick={() => download(kind)} disabled={kind === "properties" ? !propertyRows.length : !s}><Download className="mr-1.5 h-4 w-4" /> CSV</Button></div>)}</CardContent></Card>}
      <Card className="lg:col-span-2"><CardHeader><CardTitle>Operations context</CardTitle></CardHeader><CardContent className="space-y-4"><div className="flex items-center justify-between"><span className="text-sm text-slate-500">Properties loaded</span><strong>{properties.data?.length ?? "—"}</strong></div><div className="flex items-center justify-between"><span className="text-sm text-slate-500">Open work orders</span><strong>{!seesRepairs ? "—" : maintenance.isLoading ? "…" : open}</strong></div><div className="rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-500"><Building2 className="mb-2 h-4 w-4 text-blue-700" />Exports include only loaded records. No occupancy or financial values are inferred from property count.</div></CardContent></Card></div>
  </main><BottomNavigation role={user?.role || "property_manager"} active="reports" /></div>;
}