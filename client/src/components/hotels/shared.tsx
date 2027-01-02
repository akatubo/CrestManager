import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { HotelPayout } from "@shared/schema";
import type { Category, DayFigures, HotelTotals, Ledgers } from "@shared/hotel";

export type HotelCode = { code: string; description: string; category: Category };
export type HotelRow = { id: string; name: string; lastDay: string | null; missing: number; month: HotelTotals };
export type HotelMonth = {
  hotel: { id: string; name: string; hasManager: boolean; canEdit: boolean }; month: string; codes: HotelCode[]; missing: { count: number; first: string[] };
  payouts: HotelPayout[]; total: HotelTotals; days: (DayFigures & { totals: HotelTotals })[];
};
type Money = { paidOut: string; fees: string | null };
export type HotelReport = {
  hotel: { id: string; name: string }; total: HotelTotals & Money; byMonth: (HotelTotals & Money & { month: string })[];
  ledgers: { day: string; balances: Ledgers } | null;
};

export const monthName = (month: string) => new Date(`${month.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const isDay = (value: string | null): value is string => /^\d{4}-\d{2}-\d{2}$/.test(value ?? "");

/** Saves, unless the server finds something to check. Then the person can look again or save anyway. */
export function useCheckedSave(success: string, onSaved: () => void) {
  const { toast } = useToast();
  const [problems, setProblems] = useState<string[]>([]);
  const save = useMutation({
    mutationFn: async ({ url, method, body }: { url: string; method: string; body: object }) => (await apiRequest(method, url, body)).json() as Promise<{ saved: boolean; problems?: string[] }>,
    onSuccess: (result) => {
      if (!result.saved) return setProblems(result.problems ?? []);
      queryClient.invalidateQueries();
      toast({ title: success });
      onSaved();
    },
    onError: (error: Error) => toast({ title: "That didn't work", description: error.message, variant: "destructive" }),
  });
  return { save, problems, clear: () => setProblems([]) };
}

export const Problems = ({ problems, title = "Please check before saving" }: { problems: string[]; title?: string }) => (
  <div role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-4 text-sm text-amber-950">
    <p className="font-semibold">{title}</p>
    <ul className="mt-1 list-disc space-y-1 pl-5">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>
  </div>
);

export const SaveButton = ({ pending, problems, label }: { pending: boolean; problems: string[]; label: string }) => (
  <Button type="submit" disabled={pending}>{pending ? "Saving…" : problems.length ? "It's correct, save anyway" : label}</Button>
);

export const Stats = ({ items }: { items: readonly (readonly [string, string])[] }) => (
  <dl className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 lg:grid-cols-[repeat(4,minmax(0,1fr))]">
    {items.map(([label, value]) => <div key={label} className="rounded-xl border bg-white p-4"><dt className="text-sm text-slate-600">{label}</dt><dd className="mt-1 break-words text-lg font-bold">{value}</dd></div>)}
  </dl>
);
