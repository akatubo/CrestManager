import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FinancePage, useFinanceAction } from "@/components/finance/shared";
import { Confirm, Empty, Loaded, Section, TextLink, type Question } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/hooks/use-auth";
import { money, showDate } from "@/lib/format";

export type Check = { kind: "rent" | "expense" | "repair" | "guest"; id: string; what: string; where: string; amount: string; enteredBy: string | null; date: string; link: string | null; toLandlord: boolean; canConfirm: boolean };

const answer = ({ kind, id, amount }: Check, approve: boolean, reason?: string) => {
  const body = { approve, ...(reason ? { reason } : {}) };
  switch (kind) {
    case "rent": return { method: "PATCH", url: `/api/payments/${id}`, body: { status: approve ? "completed" : "failed" } };
    case "expense": return { url: `/api/expenses/${id}/check`, body };
    // The amount is sent back so a changed estimate isn't passed by mistake.
    case "repair": return { url: `/api/maintenance/${id}/check-cost`, body: { ...body, amount } };
    case "guest": return { url: `/api/shortlets/money/${id}/check`, body };
  }
};

export default function Checks() {
  const holds = useAccess().can("confirm_money");
  const query = useQuery<Check[]>({ queryKey: ["/api/checks"], staleTime: 0 });
  const [asking, setAsking] = useState<{ row: Check; approve: boolean } | null>(null);
  const save = useFinanceAction({ success: "Saved", quiet: true, onSuccess: () => setAsking(null) });
  const row = asking?.row;
  const question: Question | null = !row ? null : {
    facts: [["Entry", row.what], ["For", row.where], ["Amount", money(row.amount)], !!row.enteredBy && ["Entered by", row.enteredBy]],
    ...(asking!.approve ? row.toLandlord ? { title: "Send this to the landlord?", body: "It counts once the landlord approves it.", confirm: `Send ${money(row.amount)}` } : { title: "Confirm this entry?", body: "It then counts in balances and reports.", confirm: `Confirm ${money(row.amount)}` }
      : row.kind === "rent" ? { title: "Mark as not received?", body: "The rent stays owing.", confirm: "Not received", danger: true } : { title: "Reject this entry?", body: "It won't count anywhere.", confirm: "Reject", danger: true, reason: { label: "What is wrong?", hint: row.enteredBy ? `${row.enteredBy} will see this.` : undefined } }),
  };
  return (
    <FinancePage title="Payments" subtitle="Entries that don't count yet" current="/checks">
      <p className="mb-4 max-w-prose text-sm text-muted-foreground">None of this counts in any balance or report until it is confirmed. Expenses, repair costs, refunds and kept deposits then go to the landlord to approve.</p>
      <Section flush><Loaded queries={[query]} what="what needs checking">{query.data?.length ? <ul className="divide-y">{query.data.map((item) => (
        <li key={`${item.kind} ${item.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <div className="min-w-0 flex-1 basis-52"><p className="break-words font-semibold">{item.what}</p><p className="break-words text-sm text-muted-foreground">{item.where}</p><p className="break-words text-sm text-muted-foreground">{item.enteredBy && `Entered by ${item.enteredBy}, `}{showDate(item.date)}</p></div>
          <span className="text-lg font-semibold tabular-nums">{money(item.amount)}</span>
          <div className="flex w-full flex-wrap items-center gap-2 lg:w-auto lg:justify-end">{item.link && <TextLink href={item.link} className="mr-2">Open booking</TextLink>}
            {item.canConfirm ? <><Button size="sm" variant="outline" aria-label={`${item.toLandlord ? "Send to the landlord" : "Confirm"}: ${item.what}, ${money(item.amount)}`} onClick={() => setAsking({ row: item, approve: true })}>{item.toLandlord ? "Send to the landlord" : "Confirm"}</Button><Button size="sm" variant="ghost" aria-label={`Reject: ${item.what}, ${money(item.amount)}`} onClick={() => setAsking({ row: item, approve: false })}>Reject</Button></>
              : <p className="text-sm text-amber-700">{holds ? "Above your limit. Your company's main account checks this one." : "Waiting to be checked"}</p>}</div>
        </li>))}</ul> : <Empty title="Nothing is waiting to be checked">Entries your team makes above their limit show here.</Empty>}</Loaded></Section>
      <Confirm question={question} pending={save.isPending} error={save.error} onClose={() => { setAsking(null); save.reset(); }} run={(reason) => asking && save.mutate(answer(asking.row, asking.approve, reason))} />
    </FinancePage>
  );
}
