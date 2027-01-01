import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import { Confirm, type Question } from "@/components/app/ui";
import { FinancePage, naira, showDate } from "@/components/finance/shared";
import { Problems, SaveButton, useCheckedSave } from "@/components/hotels/shared";
import { Field, moneyInput } from "@/components/shortlets/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { addDays, addMonths, lagosDate } from "@shared/rent";

export default function HotelPayoutPage() {
  const { id } = useParams();
  const [, go] = useLocation();
  const today = lagosDate(), thisMonth = `${today.slice(0, 7)}-01`;
  const [value, setValue] = useState({ periodFrom: addMonths(thisMonth, -1), periodTo: addDays(thisMonth, -1), paidOn: today, revenue: "", deductions: "", deductionsNote: "", reference: "" });
  const [asking, setAsking] = useState<Question | null>(null);
  const { save, problems, clear } = useCheckedSave("Payout recorded", () => go(`/hotels/${id}`, { replace: true }));
  const dates = !!value.periodFrom && !!value.periodTo && value.periodFrom <= value.periodTo;
  const reported = useQuery<{ revenue: string; missing: number }>({ queryKey: [`/api/hotels/${id}/reported?from=${value.periodFrom}&to=${value.periodTo}`], enabled: dates, staleTime: 0 });
  const bind = (key: keyof typeof value) => ({ id: key, value: value[key], onChange: (event: { target: { value: string } }) => { clear(); setValue({ ...value, [key]: event.target.value }); } });
  const amount = Number(value.revenue || 0) - Number(value.deductions || 0), deducting = Number(value.deductions) > 0;
  const from = reported.data;
  return (
    <FinancePage title="Record payout" subtitle="Money received from the hotel" current="/hotels">
      <Card><CardContent className="p-5"><form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        setAsking({ title: "Save this payout?", body: "The management fee is worked out from it, and the balance between manager and landlord changes.", confirm: `Save ${naira(Math.max(0, amount))}`, facts: [["Days covered", `${showDate(value.periodFrom)} to ${showDate(value.periodTo)}`], ["Revenue", naira(value.revenue || "0")], deducting && ["Deducted", naira(value.deductions)], ["Paid out", naira(Math.max(0, amount))], ["Date paid", showDate(value.paidOn)]] });
      }}>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="First day it covers" type="date" required max={today} {...bind("periodFrom")} />
          <Field label="Last day it covers" type="date" required min={value.periodFrom} max={today} {...bind("periodTo")} />
          <Field label="Date paid" type="date" required max={today} {...bind("paidOn")} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Revenue for those days, before tax (₦)" required {...moneyInput} min="0.01" {...bind("revenue")} />
          <Field label="What the hotel deducted (₦)" {...moneyInput} {...bind("deductions")} hint="Its running costs and charges. Leave empty for none." />
        </div>
        {from && Number(from.revenue) > 0 && <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600"><span>The daily reports show {naira(from.revenue)}{from.missing > 0 && `, with ${from.missing} day${from.missing === 1 ? "" : "s"} missing`}.</span>
          {Number(from.revenue) !== Number(value.revenue || 0) && <Button type="button" size="sm" variant="outline" onClick={() => { clear(); setValue({ ...value, revenue: from.revenue }); }}>Use this amount</Button>}</div>}
        {deducting && <Field label="What the deductions were for" required maxLength={500} {...bind("deductionsNote")} />}
        <Field label="Payment reference" maxLength={200} {...bind("reference")} />
        <p className="font-semibold">Paid out: {amount > 0 ? naira(amount) : "—"}</p>
        <p className="text-sm text-slate-600">The management fee is taken from this amount, and the balance between manager and landlord is updated.</p>
        {problems.length > 0 && <Problems problems={problems} />}
        <SaveButton pending={save.isPending} problems={problems} label="Save payout" />
      </form></CardContent></Card>
      <Confirm question={asking} pending={save.isPending} error={null} onClose={() => setAsking(null)}
        run={() => save.mutate({ method: "POST", url: `/api/hotels/${id}/payouts`, body: { ...value, deductions: value.deductions || "0", confirmed: problems.length > 0 } }, { onSettled: () => setAsking(null) })} />
    </FinancePage>
  );
}
