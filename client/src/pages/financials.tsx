import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { Check, Plus, ReceiptText, SearchX, X } from "lucide-react";
import { Choices, Confirm, Empty, Loaded, PropertyFilter, SearchBox, Section, Status, type Question, type Tone } from "@/components/app/ui";
import { FinancePage, useFinanceAction } from "@/components/finance/shared";
import { AddExpense } from "@/components/payments/add-expense";
import { PaymentRecords, usePaymentNames } from "@/components/payments/payment-records";
import { RecordPayment } from "@/components/payments/record-payment";
import { Button } from "@/components/ui/button";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { money, showDate, words } from "@/lib/format";
import { useProperties, type PaymentRow } from "@/lib/records";
import type { Expense } from "@shared/schema";

const PAGE = 50;
const More = ({ shown, of, more }: { shown: number; of: number; more: () => void }) => of > shown ? <div className="border-t p-3 text-center"><Button variant="ghost" onClick={more}>Show {Math.min(PAGE, of - shown)} more</Button></div> : null;

function Payments() {
  const payments = useQuery<PaymentRow[]>({ queryKey: ["/api/payments"] }), properties = useProperties();
  const { nameOf, placeOf, propertyOf } = usePaymentNames();
  const [show, setShow] = useState<"all" | "completed" | "pending" | "failed">("all"), [search, setSearch] = useState(""), [property, setProperty] = useState(""), [limit, setLimit] = useState(PAGE);
  const text = search.trim().toLowerCase();
  const rows = (payments.data ?? []).filter((row) => (!property || propertyOf(row) === property) && (!text || `${nameOf(row)} ${placeOf(row)} ${row.reference ?? ""}`.toLowerCase().includes(text)));
  // A reversed payment is listed with the ones that didn't count.
  const fits = (row: PaymentRow, id: typeof show) => id === "all" || (id === "failed" ? row.status === "failed" || !!row.reversedAt : row.status === id && !row.reversedAt);
  const list = rows.filter((row) => fits(row, show)).sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)));
  return <>
    <div className="mb-4 space-y-3"><div className="flex flex-wrap gap-3"><SearchBox label="Search tenant, unit or reference" value={search} onChange={setSearch} /><PropertyFilter properties={properties.data ?? []} value={property} onChange={setProperty} /></div>
      <Choices label="Show" value={show} onChange={setShow} options={([["all", "All"], ["completed", "Paid"], ["pending", "To check"], ["failed", "Not received or reversed"]] as const).map(([id, label]) => [id, label, payments.data ? rows.filter((row) => fits(row, id)).length : undefined] as const)} /></div>
    <Section flush><Loaded queries={[payments]} what="payment records" rows={5}>
      {list.length ? <><PaymentRecords rows={list.slice(0, limit)} /><More shown={limit} of={list.length} more={() => setLimit(limit + PAGE)} /></>
        : text || property ? <Empty icon={SearchX} title="No payments match" action={<Button variant="outline" onClick={() => { setSearch(""); setProperty(""); }}>Clear search and filter</Button>} />
        : <Empty icon={ReceiptText} title={show === "pending" ? "Nothing waiting to be checked" : "No payments here yet"}>{show === "all" && "Payments you record, and ones tenants report, show here."}</Empty>}
    </Loaded></Section>
  </>;
}

const STATE: Record<Expense["status"], { label: string; tone: Tone }> = { checking: { label: "To check", tone: "due" }, pending: { label: "Needs approval", tone: "due" }, approved: { label: "Approved", tone: "good" }, rejected: { label: "Rejected", tone: "bad" }, voided: { label: "Cancelled", tone: "quiet" } };

function Expenses() {
  const { user } = useAuth(), access = useAccess();
  const expenses = useQuery<Expense[]>({ queryKey: ["/api/expenses"] }), properties = useProperties();
  const [property, setProperty] = useState(""), [show, setShow] = useState<"all" | "waiting" | "approved">("all"), [limit, setLimit] = useState(PAGE);
  const [asking, setAsking] = useState<{ row: Expense; act: "approve" | "reject" | "cancel" } | null>(null);
  const save = useFinanceAction({ success: "Saved", quiet: true, onSuccess: () => setAsking(null) });
  const me = user?.role === "landlord" ? "landlord" : "manager";
  const nameOf = (id: string) => properties.data?.find((row) => row.id === id)?.name ?? "";
  const waiting = (row: Expense) => row.status === "pending" || row.status === "checking";
  const rows = (expenses.data ?? []).filter((row) => !property || row.propertyId === property), fits = (row: Expense, id: typeof show) => id === "all" || (id === "waiting" ? waiting(row) : row.status === "approved");
  const list = rows.filter((row) => fits(row, show));
  const facts = (row: Expense): Question["facts"] => [["Expense", row.description], ["Property", nameOf(row.propertyId)], ["Amount", money(row.amount)], !!row.paidFrom && ["Paid by", words(row.paidFrom)]];
  const question: Question | null = !asking ? null : {
    approve: { title: `Approve ${money(asking.row.amount)}?`, body: "It then counts in your reports and balances.", confirm: `Approve ${money(asking.row.amount)}`, facts: facts(asking.row) },
    reject: { title: "Reject this expense?", confirm: "Reject", danger: true, facts: facts(asking.row), reason: { label: "Why are you rejecting it?", hint: "Your manager will see this." } },
    cancel: { title: "Cancel this expense?", body: "It stays on record but no longer counts. This can't be undone.", confirm: "Cancel expense", danger: true, facts: facts(asking.row), reason: { label: "Why is it being cancelled?" } },
  }[asking.act];
  return <>
    <div className="mb-4 flex flex-wrap items-center gap-3"><PropertyFilter properties={properties.data ?? []} value={property} onChange={setProperty} />
      <Choices label="Show" value={show} onChange={setShow} options={([["all", "All"], ["waiting", "Waiting"], ["approved", "Approved"]] as const).map(([id, label]) => [id, label, expenses.data ? rows.filter((row) => fits(row, id)).length : undefined] as const)} /></div>
    <Section flush><Loaded queries={[expenses]} what="expenses" rows={5}>{list.length ? <><ul className="divide-y">{list.slice(0, limit).map((row) => {
      const state = STATE[row.status], off = row.status === "rejected" || row.status === "voided";
      return <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <div className="min-w-0 flex-1 basis-52"><p className="break-words font-semibold">{row.description}</p><p className="break-words text-sm text-muted-foreground">{nameOf(row.propertyId)} · {showDate(row.expenseDate)} · {words(row.category)}{row.vendor && ` · ${row.vendor}`}{row.paidFrom && ` · paid by ${row.paidFrom}`}</p>{off && row.decisionReason && <p className="break-words text-sm text-red-700">{row.decisionReason}</p>}</div>
        <div className="flex w-full items-center gap-3 sm:w-auto">{row.isDemo && <span className="text-xs text-muted-foreground">Sample</span>}<Status tone={state.tone}>{state.label}</Status><span className={`ml-auto min-w-24 text-right font-semibold tabular-nums ${off ? "line-through" : ""}`}>{money(row.amount)}</span></div>
        {!row.isDemo && <div className="flex w-full flex-wrap gap-2 empty:hidden lg:w-auto lg:justify-end">
          {row.status === "pending" && me === "landlord" && <><Button size="sm" variant="outline" aria-label={`Approve ${row.description}`} onClick={() => setAsking({ row, act: "approve" })}><Check aria-hidden />Approve</Button><Button size="sm" variant="ghost" aria-label={`Reject ${row.description}`} onClick={() => setAsking({ row, act: "reject" })}><X aria-hidden />Reject</Button></>}
          {row.status === "checking" && access.confirms(row.amount) && <Button asChild size="sm" variant="outline"><Link href="/checks">Check</Link></Button>}
          {!off && (row.paidFrom ?? "landlord") === me && (access.confirms(row.amount) || (row.status === "checking" && row.enteredBy === user?.id)) && <Button size="sm" variant="ghost" aria-label={`Cancel ${row.description}`} onClick={() => setAsking({ row, act: "cancel" })}>Cancel expense</Button>}
        </div>}
      </li>;
    })}</ul><More shown={limit} of={list.length} more={() => setLimit(limit + PAGE)} /></> : <Empty icon={ReceiptText} title={show === "waiting" ? "Nothing is waiting" : "No expenses here yet"}>{show === "all" && (me === "landlord" ? "Record what you spend on your properties." : "Ask the landlord to approve what a property needs.")}</Empty>}</Loaded></Section>
    <Confirm question={question} pending={save.isPending} error={save.error} onClose={() => { setAsking(null); save.reset(); }}
      run={(reason) => asking && save.mutate(asking.act === "cancel" ? { url: `/api/expenses/${asking.row.id}/void`, body: { reason } } : { url: `/api/expenses/${asking.row.id}/decision`, body: asking.act === "approve" ? { approve: true } : { approve: false, reason } })} />
  </>;
}

export default function Financials() {
  const access = useAccess(), handles = access.can("record_money", "confirm_money"), records = access.can("record_money"), me = useAuth().user?.role;
  const seesPayments = handles || access.sees("rent"), seesExpenses = handles || access.sees("income");
  const expenses = seesExpenses && (!seesPayments || new URLSearchParams(useSearch()).get("show") === "expenses");
  const [adding, setAdding] = useState<"payment" | "expense" | null>(null);
  return (
    <FinancePage title="Payments" current="/financials" action={records && (expenses
      ? <Button onClick={() => setAdding("expense")}><Plus aria-hidden />{me === "landlord" ? "Record expense" : "Ask to spend"}</Button>
      : <Button onClick={() => setAdding("payment")}><Plus aria-hidden /><span className="sm:hidden">Record</span><span className="hidden sm:inline">Record payment</span></Button>)}>
      {expenses ? <Expenses /> : seesPayments && <Payments />}
      <RecordPayment target={adding === "payment" ? "choose" : null} onClose={() => setAdding(null)} />
      <AddExpense open={adding === "expense"} onClose={() => setAdding(null)} />
    </FinancePage>
  );
}
