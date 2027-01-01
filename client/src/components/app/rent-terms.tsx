import { Plus, X } from "lucide-react";
import { Field, MoneyInput, selectClass } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { frequencyLabel, type RentFrequency } from "@shared/rent";

export type Terms = { frequency: RentFrequency; rent: string; custom: { dueDate: string; amount: string }[] };
export const termsReady = ({ frequency, rent, custom }: Terms) => frequency === "custom" ? custom.every((row) => row.dueDate && Number(row.amount) > 0) : Number(rent) > 0;

/** How often rent is paid and how much, including a list of agreed instalments. */
export function RentTerms({ value, onChange, tried, hint, min, max }: { value: Terms; onChange: (value: Terms) => void; tried: boolean; hint?: string | null; min?: string; max?: string }) {
  const { frequency, rent, custom } = value;
  const edit = (index: number, part: Partial<Terms["custom"][number]>) => onChange({ ...value, custom: custom.map((row, i) => i === index ? { ...row, ...part } : row) });
  return <>
    <div className="grid gap-5 sm:grid-cols-2">
      <Field label="Rent is paid">{(props) => <select {...props} className={selectClass} value={frequency} onChange={(event) => onChange({ ...value, frequency: event.target.value as RentFrequency })}>
        <option value="annual">Yearly</option><option value="biannual">Every 6 months</option><option value="quarterly">Every 3 months</option><option value="monthly">Monthly</option><option value="custom">In agreed instalments</option></select>}</Field>
      {frequency !== "custom" && <Field label={`Rent per ${frequencyLabel[frequency]}`} hint={hint} error={tried && !(Number(rent) > 0) && "Enter the rent."}>{(props) => <MoneyInput {...props} value={rent} onChange={(next) => onChange({ ...value, rent: next })} />}</Field>}
    </div>
    {frequency === "custom" && <div className="space-y-4">
      {custom.map((row, index) => <fieldset key={index}><legend className="mb-2 text-sm font-semibold">Instalment {index + 1}</legend><div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2"><Field label="Due" error={tried && !row.dueDate && "Choose a date."}>{(props) => <Input {...props} type="date" min={min} max={max} value={row.dueDate} onChange={(event) => edit(index, { dueDate: event.target.value })} />}</Field>
          <Field label="Amount" error={tried && !(Number(row.amount) > 0) && "Enter an amount."}>{(props) => <MoneyInput {...props} value={row.amount} onChange={(amount) => edit(index, { amount })} />}</Field></div>
        {custom.length > 1 && <Button type="button" size="icon" variant="ghost" className="mt-[26px]" aria-label={`Remove instalment ${index + 1}`} onClick={() => onChange({ ...value, custom: custom.filter((_, i) => i !== index) })}><X aria-hidden /></Button>}
      </div></fieldset>)}
      <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...value, custom: [...custom, { dueDate: "", amount: "" }] })}><Plus aria-hidden />Add instalment</Button>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>}
  </>;
}
