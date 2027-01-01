import { useQuery } from "@tanstack/react-query";
import { LinkRow, Section, Status } from "@/components/app/ui";
import { FinancePage, QueryState, naira, showDate } from "@/components/finance/shared";
import type { HotelRow } from "@/components/hotels/shared";
import { count } from "@/lib/format";

export default function Hotels() {
  const hotels = useQuery<HotelRow[]>({ queryKey: ["/api/hotels"], staleTime: 0 });
  return (
    <FinancePage title="Hotels" subtitle="Daily figures, payouts and reports" current="/hotels">
      <QueryState query={hotels} empty={!!hotels.data && !hotels.data.length && "No hotels yet. Add a property and choose Hotel as its type."}>
        <Section flush><ul className="divide-y">{hotels.data?.map((hotel) => (
          <li key={hotel.id}><LinkRow href={`/hotels/${hotel.id}`}><div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <div className="min-w-0"><p className="break-words font-semibold">{hotel.name}</p><p className="text-sm text-muted-foreground">{hotel.lastDay ? `Figures up to ${showDate(hotel.lastDay)}` : "No figures yet"}</p>{hotel.missing > 0 && <Status tone="due" className="mt-1">{count(hotel.missing, "day")} missing</Status>}</div>
            {hotel.month.days > 0 && <dl className="flex w-full flex-wrap justify-between gap-x-6 gap-y-1 text-sm sm:w-auto sm:text-right">{([["Revenue this month", naira(hotel.month.revenue)], ["Occupancy", `${hotel.month.occupancy}%`], ["Average rate", naira(hotel.month.adr)]] as const).map(([label, value]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}</dl>}
          </div></LinkRow></li>))}</ul></Section>
      </QueryState>
    </FinancePage>
  );
}
