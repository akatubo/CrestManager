import { Link } from "wouter";
import { Status } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { useAccess } from "@/hooks/use-auth";
import { count, daysSince, money, showDate } from "@/lib/format";
import { canRecord, rentState, stillOwed, type RentRow } from "@/lib/records";
import { unitName } from "@shared/places";

/** Rents with what was paid, what is left and a button to record the next payment. */
export function RentRows({ rows, onRecord, showWho = true }: { rows: RentRow[]; onRecord: (row: RentRow) => void; showWho?: boolean }) {
  const access = useAccess();
  return <ul className="divide-y">{rows.map((row) => {
    const state = rentState(row), late = state.id === "overdue", left = stillOwed(row);
    return <li key={row.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="min-w-0 flex-1 basis-52">
        {showWho ? <Link href={`/tenants/${row.tenantId}`} className="break-words font-semibold underline-offset-4 hover:underline">{row.tenantName}</Link> : <p className="font-semibold">Due {showDate(row.dueDate)}</p>}
        <p className="break-words text-sm text-muted-foreground">{showWho && `${row.propertyName}, ${unitName(row.unitNumber)} · due ${showDate(row.dueDate)}`}{late && `${showWho ? " · " : ""}${count(daysSince(row.dueDate), "day")} late`}{!showWho && !late && unitName(row.unitNumber, true)}</p>
      </div>
      <Status tone={state.tone}>{state.label}</Status>
      <div className="ml-auto text-right tabular-nums sm:min-w-36"><p className="font-semibold">{money(state.id === "paid" || state.id === "ended" ? row.amount : left || row.amount)}{Number(row.paid) > 0 && left > 0 && " left"}</p>
        {Number(row.paid) > 0 && state.id !== "paid" && <p className="text-xs text-muted-foreground">{money(row.paid)} of {money(row.amount)} paid</p>}
        {Number(row.pending) > 0 && <p className="text-xs text-amber-700">{money(row.pending)} to check</p>}</div>
      {canRecord(row, access) ? <Button size="sm" variant="outline" className="w-full sm:w-auto" aria-label={`Record payment from ${row.tenantName}, due ${showDate(row.dueDate)}`} onClick={() => onRecord(row)}>Record payment</Button> : access.can("record_money") && <span className="hidden w-[126px] sm:block" aria-hidden />}
    </li>;
  })}</ul>;
}
