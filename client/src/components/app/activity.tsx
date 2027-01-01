import { money, showDate, showMonth, words } from "@/lib/format";
import type { FinancialSummary } from "@shared/schema";

type Item = FinancialSummary["recentActivity"][number];
const activityText = (item: Item) => {
  const [first, state = ""] = item.description.split(" — ");
  if (item.type === "payment") return `${showMonth(first)} · ${state === "completed" ? "Paid" : state === "pending" ? "Waiting to be checked" : "Not received"}`;
  if (item.type === "maintenance") return `Repair · ${words(state)}`;
  return item.description;
};

export const Activity = ({ items }: { items: Item[] }) => (
  <ul className="divide-y">{items.map((item) => (
    <li key={`${item.type} ${item.id}`} className="flex items-start justify-between gap-4 px-4 py-3">
      <div className="min-w-0"><p className="break-words font-medium">{words(item.title)}</p><p className="break-words text-sm text-muted-foreground">{activityText(item)}</p></div>
      <div className="shrink-0 text-right text-sm"><p className="font-semibold tabular-nums">{item.amount === undefined ? "" : money(item.amount)}</p><p className="text-muted-foreground">{showDate(item.date)}</p></div>
    </li>))}</ul>
);
