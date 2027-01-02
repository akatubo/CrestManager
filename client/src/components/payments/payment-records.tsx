import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Check, ReceiptText, Undo2, X } from "lucide-react";
import { Confirm, Status, type Question } from "@/components/app/ui";
import { ReceiptPanel, type ReceiptData } from "@/components/payments/receipt";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { money, showDate, showMonth, words } from "@/lib/format";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useRent, useTenants, type PaymentRow } from "@/lib/records";
import { unitName } from "@shared/places";

const received = (row: PaymentRow) => row.paidAmount ?? row.amount;
const stateOf = (row: PaymentRow) => row.reversedAt ? { label: "Reversed", tone: "bad" as const } : { completed: { label: "Paid", tone: "good" as const }, pending: { label: "To check", tone: "due" as const }, failed: { label: "Not received", tone: "bad" as const } }[row.status];

/** Whose payment it is and for which unit, including people who have since left. */
export function usePaymentNames() {
  const tenants = useTenants(), rent = useRent();
  const names = new Map<string, string>(), places = new Map<string, { place: string; propertyId: string }>();
  for (const row of tenants.data ?? []) { names.set(row.id, row.name); if (row.unitId) places.set(row.unitId, { place: `${row.propertyName}, ${unitName(row.unitNumber)}`, propertyId: row.propertyId! }); }
  for (const row of rent.data ?? []) { names.set(row.tenantId, row.tenantName); places.set(row.unitId, { place: `${row.propertyName}, ${unitName(row.unitNumber)}`, propertyId: row.propertyId }); }
  return { nameOf: (row: PaymentRow) => names.get(row.tenantId) ?? "A past tenant", placeOf: (row: PaymentRow) => places.get(row.unitId)?.place ?? "", propertyOf: (row: PaymentRow) => places.get(row.unitId)?.propertyId };
}

/** Payment records, each with its receipt and whatever this person may do about it. */
export function PaymentRecords({ rows, showWho = true }: { rows: PaymentRow[]; showWho?: boolean }) {
  const { confirms } = useAccess(), { user } = useAuth(), { toast } = useToast();
  const { nameOf, placeOf } = usePaymentNames();
  const [receipt, setReceipt] = useState<ReceiptData | null>(null), [asking, setAsking] = useState<{ row: PaymentRow; act: "confirm" | "reject" | "reverse" } | null>(null);
  const change = useMutation({
    mutationFn: async ({ method, url, body }: { method: string; url: string; body: unknown; said: string }) => { await apiRequest(method, url, body); },
    onSuccess: (_, { said }) => { queryClient.invalidateQueries(); toast({ title: said }); setAsking(null); },
  });
  const facts = (row: PaymentRow) => [["Tenant", nameOf(row)], ["Unit", placeOf(row) || "—"], ["Amount", money(received(row))], ["Rent due", showMonth(row.period)], !!row.reference && ["Reference", row.reference]] as Question["facts"];
  const question: Question | null = !asking ? null : {
    confirm: { title: "Did this money arrive?", body: "Check your bank first. Once confirmed it counts as paid, and the tenant is told.", confirm: `Confirm ${money(received(asking.row))}`, facts: facts(asking.row) },
    reject: { title: "Mark as not received?", body: "The rent stays owing. The tenant will see that the payment wasn't accepted.", confirm: "Not received", danger: true, facts: facts(asking.row) },
    reverse: { title: "Reverse this payment?", body: `This can't be undone. ${money(received(asking.row))} becomes owed again.`, confirm: `Reverse ${money(received(asking.row))}`, danger: true, facts: facts(asking.row), reason: { label: "Why is it being reversed?", hint: `The tenant and the ${user?.role === "landlord" ? "manager" : "landlord"} will see this.` } },
  }[asking.act];
  const run = (reason?: string) => {
    if (!asking) return;
    const { row, act } = asking;
    change.mutate(act === "reverse" ? { method: "POST", url: `/api/payments/${row.id}/reverse`, body: { reason }, said: "Payment reversed" } : { method: "PATCH", url: `/api/payments/${row.id}`, body: { status: act === "confirm" ? "completed" : "failed" }, said: act === "confirm" ? "Payment confirmed" : "Marked as not received" });
  };
  return <>
    <ul className="divide-y">{rows.map((row) => {
      const state = stateOf(row), done = row.status === "completed" && !row.reversedAt, name = nameOf(row), about = `${money(received(row))} from ${name}, ${showMonth(row.period)}`;
      const canAct = !row.isDemo && !row.reversedAt && confirms(received(row));
      return <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-52"><p className="break-words font-semibold">{showWho ? name : showMonth(row.period)}</p>
          <p className="break-words text-sm text-muted-foreground">{showWho && `${placeOf(row)}${placeOf(row) ? " · " : ""}${showMonth(row.period)} · `}{showDate(row.paymentDate)} · {words(row.paymentMethod)}{row.reference && ` · ${row.reference}`}</p>
          {row.reversedAt && <p className="break-words text-sm text-red-700">{row.reversalReason}</p>}</div>
        <div className="flex w-full items-center gap-3 sm:w-auto">{row.isDemo && <span className="text-xs text-muted-foreground">Sample</span>}<Status tone={state.tone}>{state.label}</Status><span className={`ml-auto min-w-24 text-right font-semibold tabular-nums ${row.reversedAt || row.status === "failed" ? "line-through" : ""}`}>{money(received(row))}</span></div>
        <div className="flex w-full flex-wrap gap-2 empty:hidden lg:w-auto lg:justify-end lg:basis-52">
          {row.status === "pending" && canAct && <><Button size="sm" variant="outline" aria-label={`Confirm ${about}`} onClick={() => setAsking({ row, act: "confirm" })}><Check aria-hidden />Confirm</Button><Button size="sm" variant="ghost" aria-label={`Reject ${about}`} onClick={() => setAsking({ row, act: "reject" })}><X aria-hidden />Not received</Button></>}
          {done && <Button size="sm" variant="ghost" aria-label={`Receipt for ${about}`} onClick={() => setReceipt({ id: row.id, tenant: name, place: placeOf(row) || "—", period: row.period, amount: received(row), method: row.paymentMethod, reference: row.reference, date: row.paymentDate })}><ReceiptText aria-hidden />Receipt</Button>}
          {done && canAct && <Button size="sm" variant="ghost" aria-label={`Reverse ${about}`} onClick={() => setAsking({ row, act: "reverse" })}><Undo2 aria-hidden />Reverse</Button>}
        </div>
      </li>;
    })}</ul>
    <ReceiptPanel receipt={receipt} onClose={() => setReceipt(null)} />
    <Confirm question={question} pending={change.isPending} error={change.error} onClose={() => { setAsking(null); change.reset(); }} run={run} />
  </>;
}
