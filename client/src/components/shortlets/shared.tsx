import type { ChangeEvent, ReactNode } from "react";
import type { Booking, BookingMoney, ShortletSettings } from "@shared/schema";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput, selectClass } from "@/components/app/ui";
import { nairaText } from "@shared/hotel";

export type CalendarUnit = { id: string; unitNumber: string; propertyId: string; propertyName: string; rentAmount: string; settings: ShortletSettings; ready: boolean };
export type FeedState = { id: string; unitId: string; source: "airbnb" | "booking_com"; connected: boolean; lastSyncedAt: string | null; lastError: string | null; conflicts: { uid: string; checkIn: string; checkOut: string }[] };
export type CalendarData = {
  units: CalendarUnit[]; bookings: Booking[]; nights: { unitId: string; night: string; bookingId: string }[]; today: Booking[];
  approvals: (BookingMoney & { booking: Booking })[]; feeds: FeedState[];
};

export const guestOf = (booking: Pick<Booking, "kind" | "guestName" | "source">) =>
  booking.kind === "block" ? "Closed" : booking.guestName || (booking.source === "airbnb" ? "Airbnb guest" : booking.source === "booking_com" ? "Booking.com guest" : "Guest");

export const TONE: Record<Booking["status"], string> = {
  booked: "bg-blue-100 text-blue-950", checked_in: "bg-emerald-200 text-emerald-950", checked_out: "bg-slate-200 text-slate-800",
  cancelled: "bg-slate-100 text-slate-600", no_show: "bg-red-100 text-red-900",
};

/** Commas while typing, with the same lowest and highest amounts a number box would keep to. */
function Amount({ value, onChange, min, max, type: _type, step: _step, ...props }: React.ComponentProps<typeof Input>) {
  const amount = Number(value), empty = value === "" || value === undefined;
  const problem = empty ? "" : max !== undefined && amount > Number(max) ? `This can't be more than ${nairaText(max)}.` : min !== undefined && amount < Number(min) ? "Enter an amount above zero." : "";
  return <MoneyInput {...props} value={String(value ?? "")} problem={problem} onChange={(next) => onChange?.({ target: { value: next } } as ChangeEvent<HTMLInputElement>)} />;
}

export function Field({ id, label, hint, money, children, ...props }: { id: string; label: string; hint?: string; /** A ₦ amount. */ money?: boolean; children?: ReactNode } & React.ComponentProps<typeof Input>) {
  const describedBy = hint ? `${id}-hint` : undefined;
  return (
    <div className="min-w-0">
      <Label htmlFor={id}>{money ? label.replace(" (₦)", "") : label}</Label>
      {children ?? (money ? <Amount id={id} aria-describedby={describedBy} {...props} /> : <Input id={id} aria-describedby={describedBy} {...props} />)}
      {hint && <p id={describedBy} className="mt-1 text-xs text-slate-600">{hint}</p>}
    </div>
  );
}

export const moneyInput = { money: true } as const;

export const MethodSelect = ({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) => (
  <select id={id} className={selectClass} value={value} onChange={(event) => onChange(event.target.value)}>
    <option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="card">Card</option><option value="other">Other</option>
  </select>
);
