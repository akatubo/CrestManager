import type { Permission, Report, TeamAccess } from "@shared/team";

export type Access = {
  /** Set for a company's staff. The company's own account, and everyone else, has no limits here. */
  team?: TeamAccess;
  can: (...any: Permission[]) => boolean;
  sees: (...any: Report[]) => boolean;
  downloads: (...all: Report[]) => boolean;
  /** Whether they may confirm or reverse this much. */
  confirms: (amount: string | number) => boolean;
};

/** What the screens show. The server decides what is allowed, whatever this says. */
export const accessFor = (team?: TeamAccess): Access => ({
  team,
  can: (...any) => !team || any.some((key) => team.permissions[key]),
  sees: (...any) => !team || any.some((key) => team.reports[key] !== "hidden"),
  downloads: (...all) => !team || all.every((key) => team.reports[key] === "download"),
  confirms: (amount) => !team || (team.permissions.confirm_money && Number(amount) <= Number(team.confirmLimit)),
});

const everyone = () => true;
const money = ({ can }: Access) => can("record_money", "confirm_money");

/** The pages staff can open. Anything missing is for the company's own account. */
const STAFF_PAGES: Record<string, (access: Access) => boolean> = {
  "/": everyone, "/manager": everyone, "/notifications": everyone, "/account": everyone, "/manager/messages": everyone,
  "/properties": everyone, "/properties/:id": everyone, "/tenants": everyone, "/tenants/:id": everyone, "/reports": everyone,
  "/renewals": everyone, "/renewals/:id": everyone,
  "/renewals/new/:leaseId": ({ can }) => can("leases"),
  "/add-unit": ({ can }) => can("units"),
  "/add-tenant": ({ can }) => can("leases"),
  "/applicants": ({ can }) => can("leases"),
  "/applicants/:id": ({ can }) => can("leases"),
  "/tenants/:id/unit": ({ can }) => can("leases"),
  "/maintenance": ({ can, sees }) => can("maintenance") || sees("maintenance"),
  "/maintenance/:id": ({ can, sees }) => can("maintenance") || sees("maintenance"),
  "/financials": (access) => money(access) || access.sees("rent", "income"),
  "/rent-schedule": (access) => money(access) || access.sees("rent"),
  "/checks": money,
  "/balances": ({ sees }) => sees("landlords"),
  "/statement": ({ sees }) => sees("landlords"),
  "/shortlets": ({ can, sees }) => can("shortlets") || sees("shortlets"),
  "/shortlets/new": ({ can }) => can("shortlets"),
  "/shortlets/reports": ({ sees }) => sees("shortlets"),
  "/shortlets/bookings/:id": (access) => money(access) || access.can("shortlets") || access.sees("shortlets"),
  "/shortlets/units/:id": ({ can, sees }) => can("shortlets") || sees("shortlets"),
  "/hotels": ({ can, sees }) => can("hotels") || sees("hotels"),
  "/hotels/:id": ({ can, sees }) => can("hotels") || sees("hotels"),
  "/hotels/:id/day": ({ can, sees }) => can("hotels") || sees("hotels"),
  "/hotels/:id/payout": ({ can }) => can("confirm_money"),
  "/hotels/:id/reports": ({ sees }) => sees("hotels"),
  "/team": ({ can }) => can("assign"),
};

export const opens = (access: Access, path: string) => !access.team || !!STAFF_PAGES[path]?.(access);
