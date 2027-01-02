import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { selectClass } from "@/components/app/ui";
import { money, showDate, showMonth } from "@/lib/format";
import type { RentRow } from "@/pages/rent-schedule";
import { Building2, CircleAlert, Landmark, ShieldCheck } from "lucide-react";
import { unitName } from "@shared/places";

export default function PayRent() {
  const { user } = useAuth(); const { toast } = useToast(); const client = useQueryClient();
  const stats = useQuery<any>({ queryKey: ["/api/dashboard/stats"] });
  const [method, setMethod] = useState<"bank_transfer" | "other">("bank_transfer"); const [reference, setReference] = useState("");
  const schedule = useQuery<RentRow[]>({ queryKey: ["/api/rent-schedule"] });
  const [chosen, setChosen] = useState(""); const [part, setPart] = useState("");
  // Scheduled rent: pick an instalment, and pay all or part of what is left.
  const scheduled = (schedule.data ?? []).filter((row) => row.instalmentId);
  const activeLease = stats.data?.activeLease;
  // A month-by-month rent on another unit is paid whole, for the month it is due.
  const payable = (schedule.data ?? []).filter((row) => row.instalmentId ? Number(row.remaining) > Number(row.pending) : row.leaseId !== activeLease?.id && Number(row.remaining) === Number(row.amount) && Number(row.pending) === 0);
  // A month-by-month lease can already have a renewal with scheduled rent. Both can be paid.
  const monthly = !scheduled.length || (!!activeLease && !scheduled.some((row) => row.leaseId === activeLease.id));
  const instalment = payable.find((row) => row.key === chosen) ?? (monthly ? undefined : payable[0]);
  const room = instalment ? Math.round((Number(instalment.remaining) - Number(instalment.pending)) * 100) / 100 : 0;
  const unit = stats.data?.unit; const lease = activeLease; const rent = instalment ? part || String(room) : !monthly ? "" : lease?.rentAmount ?? unit?.rentAmount; const amount = rent ? Number(rent) : 0;
  const period = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
  const periodLabel = showMonth(period);
  const submit = useMutation({ mutationFn: async () => { if (!unit?.id || !rent) throw new Error("Your unit or rent amount is not linked to a lease yet. Ask your property manager."); if (!reference.trim()) throw new Error("A payment reference is required so management can verify your transfer."); const response = await apiRequest("POST", "/api/payments", { ...(instalment ? instalment.instalmentId ? { instalmentId: instalment.instalmentId } : { tenantId: user?.id, unitId: instalment.unitId, leaseId: instalment.leaseId, period: instalment.period } : { tenantId: user?.id, unitId: unit.id, leaseId: lease?.id || undefined, period }), amount: String(rent), paymentMethod: method, status: "pending", reference: reference.trim() }); try { return await response.json(); } catch { return null; } }, onSuccess: () => { client.invalidateQueries({ queryKey: ["/api/payments"] }); client.invalidateQueries({ queryKey: ["/api/dashboard/stats"] }); client.invalidateQueries({ queryKey: ["/api/rent-schedule"] }); setReference(""); setPart(""); setChosen(""); toast({ title: "Payment record submitted", description: "It remains pending until management verifies your transfer." }); }, onError: (error: Error) => toast({ title: "Payment record was not submitted", description: error.message, variant: "destructive" }) });
  return <div className="app-container"><Header title="Submit rent payment" subtitle="Verification required" showBack bgColor="bg-tenant" /><main className="mx-auto max-w-xl px-4 py-6 pb-24">
    {stats.isLoading || schedule.isLoading ? <div className="space-y-4"><div className="h-44 animate-pulse rounded-xl bg-muted" /><div className="h-52 animate-pulse rounded-xl bg-muted" /></div> : stats.isError || schedule.isError ? <Card className="border-destructive/30"><CardContent className="p-5"><CircleAlert className="mb-3 h-6 text-destructive" /><h1 className="font-semibold">Your rent details could not load.</h1><p className="mt-1 text-sm text-muted-foreground">No amount will be assumed. Please try again.</p><Button className="mt-4" variant="outline" onClick={() => { stats.refetch(); schedule.refetch(); }}>Retry</Button></CardContent></Card> : <><div className="mb-5 rounded-xl border border-[var(--primary)]/20 bg-[var(--accent)] p-4"><div className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 text-[var(--primary)]" /><div><p className="font-semibold">Transfer records are verified by management.</p><p className="mt-1 text-sm text-muted-foreground">Submitting this form does not confirm payment, clear a balance, or process a card.</p></div></div></div>
      <Card><CardContent className="p-5"><p className="finance-kicker text-xs text-[var(--primary)]">Current rent record</p><h1 className="finance-display mt-1 text-3xl font-bold">{amount ? money(amount) : scheduled.length ? "Nothing to pay" : "Amount unavailable"}</h1>{payable.length > 0 && <div className="mt-4 grid gap-3 sm:grid-cols-2"><div><Label htmlFor="instalment">Which rent is this for?</Label><select id="instalment" className={selectClass} value={instalment?.key ?? ""} onChange={(event) => { setChosen(event.target.value); setPart(""); }}>{monthly && <option value="">{periodLabel}</option>}{payable.map((row) => <option key={row.key} value={row.key}>Due {showDate(row.dueDate)}{new Set((schedule.data ?? []).map((item) => item.unitId)).size > 1 ? `, ${unitName(row.unitNumber)}` : ""}</option>)}</select></div>{instalment?.instalmentId && <div><Label htmlFor="part">Amount you paid (₦)</Label><Input id="part" type="number" min="0.01" step="0.01" max={room} value={part || String(room)} onChange={(event) => setPart(event.target.value)} /><p className="mt-1 text-xs text-muted-foreground">You can pay part of it. {money(room)} is left.</p></div>}</div>}<div className="mt-5 grid gap-3 text-sm"><div className="flex justify-between border-b pb-3"><span className="text-muted-foreground">Unit</span><strong>{instalment?.unitNumber ?? unit?.unitNumber ?? "No linked unit"}</strong></div><div className="flex justify-between border-b pb-3"><span className="text-muted-foreground">Period</span><strong>{instalment ? `Due ${showDate(instalment.dueDate)}` : periodLabel}</strong></div><div className="flex justify-between"><span className="text-muted-foreground">Status on submission</span><strong className="text-[var(--warning)]">Pending verification</strong></div></div></CardContent></Card>
      <Card className="mt-4"><CardContent className="p-5"><h2 className="font-semibold">How did you pay?</h2><RadioGroup value={method} onValueChange={(value) => setMethod(value as "bank_transfer" | "other")} className="mt-4 gap-3"><Label htmlFor="bank_transfer" className="flex cursor-pointer items-center gap-3 rounded-lg border p-4"><RadioGroupItem id="bank_transfer" value="bank_transfer" /><Landmark className="h-5 w-5 text-[var(--primary)]" /><span><strong className="block">Bank transfer</strong><span className="text-sm text-muted-foreground">Submit your bank reference for review.</span></span></Label><Label htmlFor="other" className="flex cursor-pointer items-center gap-3 rounded-lg border p-4"><RadioGroupItem id="other" value="other" /><Building2 className="h-5 w-5 text-[var(--primary)]" /><span><strong className="block">Other payment</strong><span className="text-sm text-muted-foreground">Describe it with a reference below.</span></span></Label></RadioGroup><div className="mt-4"><Label htmlFor="reference">Payment reference</Label><Input id="reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Transfer, teller, or receipt reference" /></div><Button className="mt-5 w-full" disabled={!unit?.id || !rent || (!!instalment && !(amount > 0 && amount <= room)) || !reference.trim() || submit.isPending} onClick={() => submit.mutate()}>{submit.isPending ? "Submitting record…" : "Submit for verification"}</Button>{(!unit?.id || (!rent && !scheduled.length)) && <p className="mt-3 text-sm text-destructive">Payment submission is unavailable because there is no linked unit and rent amount.</p>}{unit?.id && rent && !reference.trim() && <p className="mt-3 text-sm text-muted-foreground">A transfer or receipt reference is required for verification.</p>}</CardContent></Card></>}
  </main><BottomNavigation role="tenant" active="payments" /></div>;
}