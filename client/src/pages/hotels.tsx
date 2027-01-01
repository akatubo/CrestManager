import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { FinancePage, QueryState, naira, showDate } from "@/components/finance/shared";
import type { HotelRow } from "@/components/hotels/shared";
import { Card, CardContent } from "@/components/ui/card";

export default function Hotels() {
  const hotels = useQuery<HotelRow[]>({ queryKey: ["/api/hotels"], staleTime: 0 });
  return (
    <FinancePage title="Hotels" subtitle="Daily figures, payouts and reports" current="/hotels">
      <QueryState query={hotels} empty={!!hotels.data && !hotels.data.length && "No hotels yet. Add a property and choose Hotel as its type."}>
        <ul className="grid gap-4 md:grid-cols-2">
          {hotels.data?.map((hotel) => (
            <li key={hotel.id}><Link href={`/hotels/${hotel.id}`} className="block rounded-xl focus-visible:outline focus-visible:outline-2">
              <Card className="hover:border-slate-400"><CardContent className="space-y-3 p-5 text-sm">
                <div><h2 className="text-base font-semibold">{hotel.name}</h2><p className="text-slate-600">{hotel.lastDay ? `Figures up to ${showDate(hotel.lastDay)}` : "No figures yet"}</p></div>
                {hotel.month.days > 0 && <dl className="grid grid-cols-3 gap-2">
                  {([["Revenue this month", naira(hotel.month.revenue)], ["Occupancy", `${hotel.month.occupancy}%`], ["Average rate", naira(hotel.month.adr)]] as const).map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-slate-600">{label}</dt><dd className="break-words font-semibold">{value}</dd></div>)}
                </dl>}
                {hotel.missing > 0 && <p className="font-medium text-amber-800">{hotel.missing} day{hotel.missing === 1 ? "" : "s"} missing</p>}
              </CardContent></Card></Link></li>
          ))}
        </ul>
      </QueryState>
    </FinancePage>
  );
}
