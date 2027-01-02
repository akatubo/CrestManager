import { useEffect, useState } from "react";
import { Facts, Field, MoneyInput, Panel, SaveError, selectClass } from "@/components/app/ui";
import { useFinanceAction } from "@/components/finance/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/use-auth";
import { money, words } from "@/lib/format";
import { useProperties } from "@/lib/records";

const KINDS = ["operating", "maintenance", "utility", "insurance", "tax", "management_fee", "other"];
const BLANK = { propertyId: "", amount: "", category: "operating", description: "", vendor: "", paidFrom: "" };

export function AddExpense({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useAuth().user?.role === "landlord" ? "landlord" : "manager";
  const properties = useProperties();
  const [cost, setCost] = useState(BLANK), [tried, setTried] = useState(false), [checking, setChecking] = useState(false);
  const save = useFinanceAction({ quiet: true, success: me === "landlord" ? "Expense recorded" : "Sent to the landlord to approve", onSuccess: onClose });
  useEffect(() => { if (open) { setCost(BLANK); setTried(false); setChecking(false); save.reset(); } }, [open]);
  const set = (next: Partial<typeof BLANK>) => setCost({ ...cost, ...next });
  const property = properties.data?.find((row) => row.id === cost.propertyId), paidFrom = cost.paidFrom || me;
  const errors = { property: !cost.propertyId && "Choose a property.", amount: !(Number(cost.amount) > 0) && "Enter the amount.", description: !cost.description.trim() && "Say what it was for." };
  return (
    <Panel open={open} onClose={() => !save.isPending && onClose()} title={checking ? "Is this right?" : me === "landlord" ? "Record expense" : "Ask to spend"} description={!checking && me === "manager" ? "Get approval before you spend. It isn't counted until the landlord approves it." : undefined}
      footer={checking ? <><Button variant="outline" disabled={save.isPending} onClick={() => setChecking(false)}>Change</Button><Button disabled={save.isPending} onClick={() => save.mutate({ url: "/api/expenses", body: { ...cost, paidFrom, currency: "NGN", expenseDate: new Date().toISOString() } })}>{save.isPending ? "Saving…" : me === "landlord" ? `Record ${money(cost.amount)}` : "Send for approval"}</Button></>
        : <><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="add-expense">Check details</Button></>}>
      {checking ? <div className="space-y-4"><p className="text-center font-display text-[28px] font-semibold tabular-nums">{money(cost.amount)}</p>
        <Facts items={[["For", cost.description], ["Property", property?.name ?? ""], ["Kind", words(cost.category)], !!cost.vendor && ["Paid to", cost.vendor], ["Paid by", words(paidFrom)]]} /><SaveError error={save.error} /></div>
      : <form id="add-expense" noValidate className="space-y-5" onSubmit={(event) => { event.preventDefault(); setTried(true); if (!Object.values(errors).some(Boolean)) setChecking(true); }}>
        <Field label="Property" error={tried && errors.property}>{(props) => <select {...props} className={selectClass} value={cost.propertyId} onChange={(event) => set({ propertyId: event.target.value })}><option value="">Choose a property</option>{properties.data?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select>}</Field>
        <Field label="What was it for?" error={tried && errors.description}>{(props) => <Input {...props} value={cost.description} onChange={(event) => set({ description: event.target.value })} />}</Field>
        <Field label="Amount" error={tried && errors.amount}>{(props) => <MoneyInput {...props} value={cost.amount} onChange={(amount) => set({ amount })} />}</Field>
        <Field label="Kind">{(props) => <select {...props} className={selectClass} value={cost.category} onChange={(event) => set({ category: event.target.value })}>{KINDS.map((kind) => <option key={kind} value={kind}>{words(kind)}</option>)}</select>}</Field>
        <Field label="Paid by" hint="Whose money pays for it.">{(props) => <select {...props} className={selectClass} value={paidFrom} onChange={(event) => set({ paidFrom: event.target.value })}><option value="landlord">Landlord</option>{(me === "manager" || property?.managerId) && <option value="manager">Manager</option>}</select>}</Field>
        <Field label="Paid to" optional>{(props) => <Input {...props} value={cost.vendor} onChange={(event) => set({ vendor: event.target.value })} />}</Field>
      </form>}
    </Panel>
  );
}
