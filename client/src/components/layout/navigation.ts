import { BarChart3, BedDouble, Bell, Building2, FileText, FilePen, Handshake, Hotel, House, MessageCircle, Scale, Settings, ShieldCheck, UserRound, Users, UsersRound, WalletCards, Wrench, type LucideIcon } from "lucide-react";
import { opens, type Access } from "@/lib/access";

export type Place = {
  label: string; icon: LucideIcon; href: string;
  /** Other addresses that belong to this item. The first one a person can open is where it leads. */
  also?: string[];
  badge?: "repairs" | "checks" | "unread";
};
export type Group = { title?: string; places: Place[] };

const MONEY = ["/rent-schedule", "/financials", "/checks"];
const main = (home: string): Place[] => [
  { label: "Overview", icon: House, href: home },
  { label: "Properties", icon: Building2, href: "/properties", also: ["/add-property", "/add-unit"] },
  { label: "Tenants", icon: Users, href: "/tenants", also: ["/add-tenant", "/applicants"] },
  { label: "Payments", icon: WalletCards, href: MONEY[0], also: MONEY.slice(1), badge: "checks" },
  { label: "Maintenance", icon: Wrench, href: "/maintenance", badge: "repairs" },
];
const LETTINGS: Group = { title: "Lettings", places: [
  { label: "Renewals", icon: FilePen, href: "/renewals" },
  { label: "Shortlets", icon: BedDouble, href: "/shortlets" },
  { label: "Hotels", icon: Hotel, href: "/hotels" },
] };
const accounts = (title: string, who: string): Group => ({ title, places: [
  { label: who, icon: Scale, href: "/balances", also: ["/fee-invoices"] },
  { label: "Statements", icon: FileText, href: "/statement" },
  { label: "Management terms", icon: Handshake, href: "/agreements" },
] });
const IDS: Place = { label: "ID checks", icon: ShieldCheck, href: "/kyc-review" };
const ALERTS: Place = { label: "Notifications", icon: Bell, href: "/notifications", badge: "unread" };

const MANAGER: Group[] = [
  { places: main("/manager") }, LETTINGS, accounts("Landlords", "Who owes whom"),
  { title: "Company", places: [
    { label: "Reports", icon: BarChart3, href: "/reports" },
    { label: "Messages", icon: MessageCircle, href: "/manager/messages" },
    { label: "Team", icon: UsersRound, href: "/team" }, IDS, ALERTS,
    { label: "Your account", icon: UserRound, href: "/account" },
  ] },
];
const LANDLORD: Group[] = [
  { places: main("/landlord") }, LETTINGS, accounts("Your manager", "Who owes whom"),
  { title: "More", places: [{ label: "Reports", icon: BarChart3, href: "/landlord/reports" }, { label: "Messages", icon: MessageCircle, href: "/landlord/messages" }, IDS, ALERTS, { label: "Settings", icon: Settings, href: "/landlord/settings" }] },
];

/** What this person's menu holds, without anything they can't open. */
export function menuFor(role: string, access: Access): Group[] {
  return (role === "landlord" ? LANDLORD : MANAGER).map((group) => ({
    ...group,
    places: group.places.flatMap((place) => {
      const href = [place.href, ...(place.href === MONEY[0] ? place.also ?? [] : [])].find((path) => opens(access, path));
      // "/checks" is only for managers, so a landlord's Payments never leads there.
      return href ? [{ ...place, href }] : [];
    }),
  })).filter((group) => group.places.length);
}

// "/manager" and "/landlord" are the Overview alone. Other pages only share the start of their address.
const within = (path: string, base: string) => path === base || (!["/manager", "/landlord"].includes(base) && path.startsWith(`${base}/`));
export const isAt = (place: Place, path: string) => (place.label === "Payments" ? MONEY : [place.href, ...(place.also ?? [])]).some((base) => within(path, base));
/** Places in the menu itself don't need a back button. */
export const isTopLevel = (path: string, groups: Group[]) => groups.some((group) => group.places.some((place) => place.href === path)) || MONEY.includes(path) || path === "/applicants" || path.startsWith("/team/") && !path.startsWith("/team/people");
export const usesShell = (role?: string) => role === "property_manager" || role === "landlord";
