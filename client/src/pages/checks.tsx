import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { FinancePage, QueryState, naira, showDate, useFinanceAction } from "@/components/finance/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAccess } from "@/hooks/use-auth";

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

function CheckCard({ row, holds }: { row: Check; holds: boolean }) {
  const [rejecting, setRejecting] = useState(false), [reason, setReason] = useState("");
  const save = useFinanceAction({ success: "Saved", onSuccess: () => setRejecting(false) });
  return (
    <li><Card><CardContent className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1 basis-52"><p className="break-words font-medium">{row.what}</p><p className="break-words text-sm text-slate-600">{row.where}</p>
          <p className="break-words text-sm text-slate-600">{row.enteredBy ? `Entered by ${row.enteredBy}, ` : ""}{showDate(row.date)}</p></div>
        <p className="text-lg font-bold">{naira(row.amount)}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {row.canConfirm ? <><Button size="sm" disabled={save.isPending} onClick={() => save.mutate(answer(row, true))}>{row.toLandlord ? "Send to the landlord" : "Confirm"}</Button>
          <Button size="sm" variant="outline" aria-expanded={rejecting} disabled={save.isPending} onClick={() => setRejecting(!rejecting)}>Reject</Button></>
          : <p className="text-sm text-amber-800">{holds ? "Above your limit. Your company's main account checks this one." : "Waiting to be checked"}</p>}
        {row.link && <Link href={row.link} className="text-sm text-blue-700 underline">Open booking</Link>}
      </div>
      {rejecting && <form className="flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); save.mutate(answer(row, false, reason)); }}>
        {row.kind !== "rent" && <Input aria-label="Reason" placeholder="What is wrong?" required minLength={3} maxLength={500} className="flex-1 basis-48" value={reason} onChange={(event) => setReason(event.target.value)} />}
        <Button size="sm" type="submit" variant="destructive" disabled={save.isPending}>{row.kind === "rent" ? "Yes, it was not received" : "Reject"}</Button></form>}
    </CardContent></Card></li>
  );
}

export default function Checks() {
  const { can } = useAccess();
  const query = useQuery<Check[]>({ queryKey: ["/api/checks"], staleTime: 0 });
  return (
    <FinancePage title="Money to check" subtitle="Entries that don't count yet" current="/checks">
      <QueryState query={query} empty={!!query.data && !query.data.length && "Nothing is waiting to be checked."}>
        <p className="mb-4 text-sm text-slate-600">None of this counts in any balance or report until it is confirmed. Expenses, repair costs, refunds and kept deposits then go to the landlord to approve.</p>
        <ul className="space-y-3">{query.data?.map((row) => <CheckCard key={`${row.kind} ${row.id}`} row={row} holds={can("confirm_money")} />)}</ul>
      </QueryState>
    </FinancePage>
  );
}
