import { Link, useLocation } from "wouter";
import { ClipboardList, CreditCard, History, House, MapPin, UserRound, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = {
  tenant: [
    { id: "home", label: "Home", icon: House, href: "/tenant" },
    { id: "payments", label: "Payments", icon: CreditCard, href: "/tenant/payments" },
    { id: "maintenance", label: "Repairs", icon: Wrench, href: "/submit-maintenance" },
    { id: "profile", label: "Profile", icon: UserRound, href: "/tenant/profile" },
  ],
  maintenance_staff: [
    { id: "dashboard", label: "Home", icon: House, href: "/maintenance-staff" },
    { id: "work-orders", label: "Jobs", icon: ClipboardList, href: "/work-orders" },
    { id: "map", label: "Places", icon: MapPin, href: "/map" },
    { id: "history", label: "History", icon: History, href: "/history" },
  ],
};

/** The bottom bar for tenants and repair staff. Managers and landlords get theirs from the app shell. */
export function BottomNavigation({ role, active }: { role: string; active: string }) {
  const [location] = useLocation();
  const items = ITEMS[role as keyof typeof ITEMS];
  if (!items) return null;
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 border-t bg-card pb-[env(safe-area-inset-bottom)] print:hidden md:static md:mx-6 md:mb-6 md:rounded-xl md:border md:pb-0">
      <ul className="flex md:justify-center md:gap-1 md:px-2">
        {items.map(({ id, label, icon: Icon, href }) => {
          const here = active === id || location === href;
          return <li key={id} className="flex-1 md:flex-none"><Link href={href} aria-current={here ? "page" : undefined}
            className={cn("flex min-h-14 flex-col items-center justify-center gap-1 rounded-md px-2 py-2 text-xs focus-visible:-outline-offset-2 md:min-w-28", here ? "font-semibold text-brand-700" : "text-slate-600 hover:bg-slate-50")}><Icon className="h-5 w-5" aria-hidden />{label}</Link></li>;
        })}
      </ul>
    </nav>
  );
}
