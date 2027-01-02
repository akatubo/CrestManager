import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { Facts, Field, Loaded, MoneyInput, Panel, SaveError, selectClass } from "@/components/app/ui";
import { useFinanceAction } from "@/components/finance/shared";
import { PrintReceipt, ReceiptBody, type ReceiptData } from "@/components/payments/receipt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAccess } from "@/hooks/use-auth";
import { money, showDate, showMonth, thisMonth, words } from "@/lib/format";
import { canRecord, stillOwed, useRent, useTenants, type RentRow } from "@/lib/records";
import { unitName } from "@shared/places";

const METHODS = ["bank_transfer", "cash", "other"];

/**
 * Record rent that has come in: fill in, check, then see the receipt. Pass the
 * rent being paid, "choose" to pick one first, or null to keep it closed.
 */
export function RecordPayment({ target, tenantId, onClose }: { target: RentRow | "choose" | null; tenantId?: string; onClose: () => void }) {
  const access = useAccess();
  const rent = useRent(), tenants = useTenants();
  const [step, setStep] = useState<"form" | "check" | "done">("form");
  const [key, setKey] = useState(""), [amount, setAmount] = useState(""), [method, setMethod] = useState("bank_transfer"), [reference, setReference] = useState("");
  // Rent that isn't on the list, such as a month paid early on an older lease.
  const [other, setOther] = useState(false), [person, setPerson] = useState(""), [month, setMonth] = useState(thisMonth());
  const [tried, setTried] = useState(false), [saved, setSaved] = useState<ReceiptData | "checking" | null>(null);

  const choices = (rent.data ?? []).filter((row) => canRecord(row, access) && (!tenantId || row.tenantId === tenantId));
  const row = other ? undefined : typeof target === "object" && target ? target : choices.find((item) => item.key === key);
  const tenant = other ? tenants.data?.find((item) => item.id === person) : undefined;
  const pick = (next?: RentRow) => { setKey(next?.key ?? ""); setAmount(next ? String(stillOwed(next)) : ""); };

  useEffect(() => {
    if (!target) return;
    setStep("form"); setMethod("bank_transfer"); setReference(""); setOther(false); setPerson(tenantId ?? ""); setMonth(thisMonth()); setTried(false); setSaved(null); save.reset();
    pick(target === "choose" ? undefined : target);
  }, [target]);

  const save = useFinanceAction({ quiet: true, success: (result) => (result?.status === "pending" ? "Saved. It counts once it has been checked" : "Payment recorded"), onSuccess: (result) => {
    setSaved(result?.status === "pending" ? "checking" : { id: String(result?.id ?? ""), tenant: who, place, period, amount, method, reference, date: result?.paymentDate ?? new Date().toISOString(), left: row ? Math.max(0, owed - Number(amount)) : null });
    setStep("done");
  } });

  const owed = row ? stillOwed(row) : 0;
  const who = row?.tenantName ?? tenant?.name ?? "", place = row ? `${row.propertyName}, ${unitName(row.unitNumber)}` : tenant ? `${tenant.propertyName}, ${unitName(tenant.unitNumber)}` : "", period = row?.period ?? month;
  const value = Number(amount), left = owed - value;
  const errors = {
    who: !row && !tenant && (other ? "Choose who paid." : "Choose the rent that was paid."),
    month: other && !/^\d{4}-\d{2}$/.test(month) && "Choose the month this rent is for.",
    amount: !(value > 0) ? "Enter the amount you received." : row?.instalmentId && left < 0 ? `That is ${money(-left)} more than is left to pay. Record the extra against the next rent.` : false as const,
  };
  const ok = !errors.who && !errors.month && !errors.amount;
  const submit = () => save.mutate({ url: "/api/payments", body: {
    ...(row ? (row.instalmentId ? { instalmentId: row.instalmentId } : { leaseId: row.leaseId, unitId: row.unitId, tenantId: row.tenantId, period: row.period }) : { unitId: tenant!.unitId, tenantId: tenant!.id, period: month }),
    amount, paymentMethod: method, reference, status: "completed",
  } });

  const footer = step === "form" ? <><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="record-payment">Check details</Button></>
    : step === "check" ? <><Button variant="outline" disabled={save.isPending} onClick={() => setStep("form")}>Change</Button><Button disabled={save.isPending} onClick={submit}>{save.isPending ? "Saving…" : `Record ${money(amount)}`}</Button></>
    : saved === "checking" ? <Button onClick={onClose}>Done</Button> : <><PrintReceipt /><Button onClick={onClose}>Done</Button></>;

  return (
    <Panel open={!!target} onClose={() => !save.isPending && onClose()} footer={footer} className={step === "done" ? "print-alone" : undefined}
      title={step === "form" ? "Record payment" : step === "check" ? "Is this right?" : saved === "checking" ? "Waiting to be checked" : "Payment receipt"}>
      {step === "form" && <form id="record-payment" noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); setTried(true); if (ok) setStep("check"); }}>
        {target === "choose" && !other && <Loaded queries={[rent]} what="the rent list" rows={2}>
          <Field label="Which rent was paid?" error={tried && errors.who} hint={!choices.length && "No rent is waiting to be paid."}>{(props) => (
            <select {...props} className={selectClass} value={key} onChange={(event) => pick(choices.find((item) => item.key === event.target.value))}>
              <option value="">Choose a tenant and month</option>
              {choices.map((item) => <option key={item.key} value={item.key}>{item.tenantName}, {unitName(item.unitNumber)} · {showMonth(item.period)} · {money(stillOwed(item))}</option>)}
            </select>)}</Field>
        </Loaded>}
        {other && <>
          <Field label="Who paid?" error={tried && errors.who}>{(props) => (
            <select {...props} className={selectClass} value={person} onChange={(event) => { setPerson(event.target.value); setAmount(String(Number(tenants.data?.find((item) => item.id === event.target.value)?.rentAmount ?? 0) || "")); }}>
              <option value="">Choose a tenant</option>
              {tenants.data?.filter((item) => item.unitId).map((item) => <option key={item.id} value={item.id}>{item.name}, {item.propertyName}, {unitName(item.unitNumber)}</option>)}
            </select>)}</Field>
          <Field label="Rent for" error={tried && errors.month}>{(props) => <Input {...props} type="month" value={month} onChange={(event) => setMonth(event.target.value)} />}</Field>
        </>}
        {row && <Facts className="rounded-lg bg-slate-100 px-3" items={[["Tenant", row.tenantName], ["Unit", `${row.propertyName}, ${row.unitNumber}`], ["Rent due", showDate(row.dueDate)], ["Rent", money(row.amount)], Number(row.paid) > 0 && ["Already paid", money(row.paid)], Number(row.pending) > 0 && ["Waiting to be checked", money(row.pending)], ["Left to pay", money(owed)]]} />}
        {target === "choose" && access.can("record_money") && <button type="button" className="min-h-11 text-left text-sm font-semibold text-primary underline-offset-4 hover:underline" onClick={() => { setOther(!other); setTried(false); pick(); }}>{other ? "Choose from the rent list instead" : "It's for a month that isn't listed"}</button>}
        <Field label="Amount received" error={(tried || (!!row?.instalmentId && left < 0)) && errors.amount}>{(props) => <MoneyInput {...props} value={amount} onChange={setAmount} />}</Field>
        {row && value > 0 && left >= 0 && <p role="status" className={`rounded-lg px-3 py-2.5 text-sm ${left === 0 ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>{left === 0 ? "This pays the rent in full." : <>After this, <strong className="tabular-nums">{money(left)}</strong> is left to pay.</>}</p>}
        <Field label="How was it paid?">{(props) => <select {...props} className={selectClass} value={method} onChange={(event) => setMethod(event.target.value)}>{METHODS.map((item) => <option key={item} value={item}>{words(item)}</option>)}</select>}</Field>
        <Field label="Reference" optional hint="For example, the bank transfer reference.">{(props) => <Input {...props} value={reference} onChange={(event) => setReference(event.target.value)} />}</Field>
      </form>}
      {step === "check" && <div className="space-y-4">
        <p className="text-center text-[28px] font-bold tabular-nums">{money(amount)}</p>
        <Facts items={[["From", who], ["For", place], ["Rent due", row ? showDate(row.dueDate) : showMonth(period)], ["Method", words(method)], !!reference && ["Reference", reference], !!row && ["Left to pay after this", money(Math.max(0, left))]]} />
        <SaveError error={save.error} />
      </div>}
      {step === "done" && (saved === "checking" ? <div className="py-4 text-center"><Clock className="mx-auto h-9 w-9 text-amber-700" aria-hidden /><p className="mt-3 font-semibold">{money(amount)} from {who} is saved</p><p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">It doesn't count as paid until someone who can confirm payments checks it.</p></div>
        : saved && <ReceiptBody receipt={saved} />)}
    </Panel>
  );
}
