import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { Field, LinkRow, MoneyInput, Panel, Section, Status, selectClass, type Question } from "@/components/app/ui";
import { FinancePage, QueryState, useAsk } from "@/components/finance/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAccess, useAuth } from "@/hooks/use-auth";
import { showFirstProblem } from "@/lib/forms";
import { money, showDate } from "@/lib/format";
import { lagosDate } from "@shared/rent";
import type { FeeInvoice, Settlement } from "@shared/schema";

type Balance = { counterpartyId: string; name: string; managerOwes: string | null; unassigned: string };
type SettlementRow = Settlement & { counterpartyName: string; awaitingMe: boolean };
type InvoiceRow = FeeInvoice & { counterpartyName: string };
type Side = "manager" | "landlord";
type Draft = { counterpartyId: string; name: string; paidBy: Side; amount: string; paidOn: string; reference: string };

function Settle({ start, me, onClose }: { start: Draft; me: Side; onClose: () => void }) {
  const [draft, setDraft] = useState(start), [tried, setTried] = useState(false), { ask, dialog } = useAsk(onClose);
  const mine = draft.paidBy === me, other: Side = me === "manager" ? "landlord" : "manager", today = lagosDate();
  const wrong = { amount: !(Number(draft.amount) > 0) && "Enter an amount.", paidOn: (!draft.paidOn || draft.paidOn > today) && "Choose today or an earlier date." };
  const { name, ...body } = draft;
  return (
    <Panel open onClose={onClose} title="Record a payment" description={`Between you and ${name}`} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="settle">Continue</Button></>}>
      <form id="settle" noValidate className="space-y-5" onSubmit={(event) => {
        event.preventDefault(); setTried(true);
        if (wrong.amount || wrong.paidOn) return showFirstProblem(event);
        ask({ title: mine ? `Record that you paid ${name}?` : `Record that ${name} paid you?`, body: mine ? `${name} has to confirm it before the balance changes.` : "The balance between you changes straight away.", confirm: `Record ${money(draft.amount)}`, facts: [["From", mine ? "You" : name], ["To", mine ? name : "You"], ["Amount", money(draft.amount)], ["Date paid", showDate(draft.paidOn)], !!draft.reference && ["Reference", draft.reference]] },
          { url: "/api/settlements", body: { ...body, reference: draft.reference || undefined }, said: "Payment recorded" });
      }}>
        <Field label="Who paid?">{(props) => <select {...props} className={selectClass} value={draft.paidBy} onChange={(event) => setDraft({ ...draft, paidBy: event.target.value as Side })}><option value={me}>I paid {name}</option><option value={other}>{name} paid me</option></select>}</Field>
        <Field label="Amount" error={tried && wrong.amount}>{(props) => <MoneyInput {...props} value={draft.amount} onChange={(amount) => setDraft({ ...draft, amount })} />}</Field>
        <Field label="Date paid" error={tried && wrong.paidOn}>{(props) => <Input {...props} type="date" max={today} value={draft.paidOn} onChange={(event) => setDraft({ ...draft, paidOn: event.target.value })} />}</Field>
        <Field label="Reference" optional>{(props) => <Input {...props} maxLength={200} value={draft.reference} onChange={(event) => setDraft({ ...draft, reference: event.target.value })} />}</Field>
      </form>{dialog}
    </Panel>
  );
}

export default function Balances() {
  const { user } = useAuth();
  // Settling up and fee invoices stay with the company's main account.
  const owner = !useAccess().team;
  const [, go] = useLocation();
  const me: Side = user?.role === "landlord" ? "landlord" : "manager";
  const balances = useQuery<Balance[]>({ queryKey: ["/api/balances"] });
  const settlements = useQuery<SettlementRow[]>({ queryKey: ["/api/settlements"], enabled: owner });
  const invoices = useQuery<InvoiceRow[]>({ queryKey: ["/api/fee-invoices"], enabled: owner });
  const [draft, setDraft] = useState<Draft | null>(null);
  const invoice = useAsk((row) => go(`/fee-invoices/${row.id}`)), decide = useAsk();
  // Positive means this user owes the other person.
  const iOwe = (row: Balance) => (me === "manager" ? Number(row.managerOwes) : -Number(row.managerOwes));
  const who = (row: Balance, owed: number) => !owed ? row.name : owed > 0 ? `${owner ? "You owe" : "The company owes"} ${row.name}` : `${row.name} owes ${owner ? "you" : "the company"}`;
  const answer = (row: SettlementRow, confirm: boolean) => decide.ask({ title: confirm ? "Did you receive this money?" : "Mark as not received?", body: confirm ? "Check your bank first. The balance changes once you confirm." : "The balance stays as it is, and they see that it wasn't received.", confirm: confirm ? `I received ${money(row.amount)}` : "Not received", danger: !confirm,
    facts: [["From", row.counterpartyName], ["Amount", money(row.amount)], ["Date paid", showDate(row.paidOn)], !!row.reference && ["Reference", row.reference]] as Question["facts"] },
    { url: `/api/settlements/${row.id}/decision`, body: { confirm }, said: confirm ? "Payment confirmed" : "Marked as not received" });

  return (
    <FinancePage title="Who owes whom" subtitle={me === "manager" ? "Balances with your landlords" : "Balances with your managers"} current="/balances">
      <div className="space-y-6">
        <QueryState query={balances} empty={!balances.data?.length && "Balances appear here once a property has both a landlord and a manager."}>
          <Section flush><ul className="divide-y">{(balances.data ?? []).map((row) => {
            const owed = iOwe(row);
            return <li key={row.counterpartyId} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">{row.managerOwes === null ? <><p className="break-words font-semibold">{row.name}</p><p className="text-sm text-muted-foreground">You don't see this balance, because it covers fees or other properties.</p></>
                  : <><p className="break-words text-sm text-muted-foreground">{who(row, owed)}</p><p className="font-display text-[22px] font-semibold tabular-nums">{owed ? money(Math.abs(owed)) : "Nothing owed"}</p></>}</div>
                <div className="flex flex-wrap gap-2">
                  {owner && <Button size="sm" variant="outline" aria-label={`Record a payment with ${row.name}`} onClick={() => setDraft({ counterpartyId: row.counterpartyId, name: row.name, paidBy: owed >= 0 ? me : me === "manager" ? "landlord" : "manager", amount: owed ? String(Math.abs(owed)) : "", paidOn: lagosDate(), reference: "" })}>Record a payment</Button>}
                  <Button asChild size="sm" variant="ghost"><Link href={`/statement?with=${row.counterpartyId}`} aria-label={`Statement for ${row.name}`}>Statement</Link></Button>
                  {owner && me === "manager" && <Button size="sm" variant="ghost" aria-label={`Issue a fee invoice to ${row.name}`} onClick={() => invoice.ask({ title: `Issue a fee invoice to ${row.name}?`, body: "It lists every management fee not yet on an invoice. Those fees are already in the balance, so nothing extra is charged.", confirm: "Issue invoice" }, { url: "/api/fee-invoices", body: { landlordId: row.counterpartyId }, said: "Invoice issued" })}>Issue fee invoice</Button>}
                </div>
              </div>
              {Number(row.unassigned) !== 0 && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{money(row.unassigned)} of rent was recorded before you agreed who receives it, so it isn't in this balance. If any of it is still owed, settle it between you.</p>}
            </li>;
          })}</ul></Section>
        </QueryState>

        {owner && <QueryState query={settlements}><Section flush title="Payments between you">{settlements.data?.length ? <ul className="divide-y">{settlements.data.map((row) => (
          <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <div className="min-w-0 flex-1 basis-48"><p className="break-words font-semibold">{row.paidBy === me ? `You paid ${row.counterpartyName}` : `${row.counterpartyName} paid you`}</p><p className="break-words text-sm text-muted-foreground">{showDate(row.paidOn)}{row.reference && ` · ${row.reference}`}</p></div>
            <div className="flex w-full items-center gap-3 sm:w-auto"><Status tone={row.status === "pending" ? "due" : row.status === "confirmed" ? "good" : "bad"}>{row.status === "pending" ? (row.awaitingMe ? "Waiting for you" : "Waiting for them") : row.status === "confirmed" ? "Confirmed" : "Not received"}</Status><span className="ml-auto min-w-24 text-right font-semibold tabular-nums">{money(row.amount)}</span></div>
            {row.awaitingMe && <div className="flex w-full gap-2 lg:w-auto"><Button size="sm" variant="outline" onClick={() => answer(row, true)}>I received it</Button><Button size="sm" variant="ghost" onClick={() => answer(row, false)}>Not received</Button></div>}
          </li>))}</ul> : <p className="p-4 text-sm text-muted-foreground">No payments recorded yet.</p>}</Section></QueryState>}

        {owner && <QueryState query={invoices}><Section flush title="Fee invoices">{invoices.data?.length ? <ul className="divide-y">{invoices.data.map((row) => (
          <li key={row.id}><LinkRow href={`/fee-invoices/${row.id}`}><div className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="font-semibold">Invoice {row.number}</p><p className="break-words text-sm text-muted-foreground">{row.counterpartyName} · {showDate(row.issuedOn)}</p></div><span className="shrink-0 font-semibold tabular-nums">{money(row.total)}</span></div></LinkRow></li>))}</ul>
          : <p className="p-4 text-sm text-muted-foreground">No fee invoices yet.</p>}</Section></QueryState>}
      </div>
      {draft && <Settle key={draft.counterpartyId} start={draft} me={me} onClose={() => setDraft(null)} />}{invoice.dialog}{decide.dialog}
    </FinancePage>
  );
}
