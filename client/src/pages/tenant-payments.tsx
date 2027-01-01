import { useQuery } from "@tanstack/react-query";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { money, showDate, showMonth, words } from "@/lib/format";
import { CreditCard, Calendar, AlertCircle } from "lucide-react";

const label = (s: string) => s === "completed" ? "Paid" : s === "in_progress" ? "Processing" : s.charAt(0).toUpperCase()+s.slice(1);
export default function TenantPayments() {
  const q = useQuery<any[]>({ queryKey: ["/api/payments"] });
  const payments = q.data || [];
  const completed = payments.filter(p => p.status === "completed");
  const total = completed.reduce((sum,p) => sum + Number(p.paidAmount ?? p.amount ?? 0), 0);
  return <div className="app-container"><Header title="Payment history" subtitle="Receipts and payment status" showBack bgColor="bg-tenant" /><main className="p-4 sm:p-6 pb-nav max-w-4xl mx-auto space-y-5">
    {q.isError && <Card className="border-red-200 bg-red-50"><CardContent className="p-4 flex gap-2 text-sm text-red-800"><AlertCircle className="w-4 h-4" />Payments could not be loaded. <button className="inline-flex min-h-11 items-center px-1 underline" onClick={() => q.refetch()}>Try again</button></CardContent></Card>}
    <div className="grid sm:grid-cols-2 gap-3"><Card><CardContent className="p-5"><p className="text-sm text-muted-foreground">Completed payments</p><p className="text-2xl font-semibold mt-2">{q.isLoading ? "…" : completed.length}</p></CardContent></Card><Card><CardContent className="p-5"><p className="text-sm text-muted-foreground">Total paid</p><p className="text-2xl font-semibold mt-2">{money(total)}</p></CardContent></Card></div>
    <div className="space-y-3">{q.isLoading ? [1,2,3].map(i=><div key={i} className="h-28 rounded-xl bg-muted animate-pulse"/>) : payments.length ? payments.map(p=><Card key={p.id}><CardContent className="p-5"><div className="flex justify-between gap-3"><div className="flex gap-3"><div className="p-2 rounded-lg bg-slate-100"><CreditCard className="w-5 h-5 text-slate-600"/></div><div><p className="font-medium">{p.period ? showMonth(p.period) : "Rent payment"}</p><p className="text-sm text-muted-foreground flex gap-1 items-center"><Calendar className="w-3 h-3"/>{p.paymentDate ? showDate(p.paymentDate) : "Date unavailable"}</p></div></div><div className="text-right"><p className="font-semibold">{money(p.paidAmount??p.amount??0)}</p><Badge variant={p.status === "completed" ? "default" : "outline"}>{p.reversedAt ? "Reversed" : label(p.status)}</Badge></div></div><p className="text-xs text-muted-foreground mt-4">{p.reference || "No reference"}{p.paymentMethod && ` · ${words(p.paymentMethod)}`}</p></CardContent></Card>) : <Card><CardContent className="p-10 text-center"><CreditCard className="mx-auto mb-3 text-muted-foreground"/><p className="font-medium">No payment history yet</p><p className="text-sm text-muted-foreground mt-1">Completed, pending, and failed payments will appear here.</p></CardContent></Card>}</div>
  </main><BottomNavigation role="tenant" active="payments"/></div>;
}