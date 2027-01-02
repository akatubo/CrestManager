/** What a company's staff can do and see. Shared by the server, which enforces it, and the screens, which hide the rest. */

export const TEAM_ROLES = { portfolio_manager: "Portfolio manager", officer: "Officer", viewer: "Viewer" } as const;
export type TeamRole = keyof typeof TEAM_ROLES;

export const PERMISSIONS = {
  units: "Add and edit units",
  leases: "Add tenants and leases, and prepare renewals",
  maintenance: "Handle repairs and assign maintenance staff",
  shortlets: "Manage shortlet bookings",
  hotels: "Enter hotel figures",
  message_tenants: "Message tenants",
  message_landlords: "Message landlords",
  record_money: "Record rent, guest payments and expenses",
  confirm_money: "Confirm and reverse payments, up to a limit",
  assign: "Assign officers and viewers to their own properties",
} as const;
export type Permission = keyof typeof PERMISSIONS;
export type Permissions = Record<Permission, boolean>;

export const REPORTS = {
  rent: "Rent due and arrears",
  income: "Income and expenses",
  occupancy: "Occupancy",
  shortlets: "Shortlets",
  hotels: "Hotels",
  maintenance: "Maintenance",
  landlords: "Landlord statements and balances",
  fees: "Company fees and earnings",
} as const;
export type Report = keyof typeof REPORTS;
export const REPORT_LEVELS = { hidden: "Hidden", view: "View", download: "View and download" } as const;
export type ReportLevel = keyof typeof REPORT_LEVELS;
export type Reports = Record<Report, ReportLevel>;

export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[];
export const REPORT_KEYS = Object.keys(REPORTS) as Report[];

const permissions = (...on: Permission[]) => Object.fromEntries(PERMISSION_KEYS.map((key) => [key, on.includes(key)])) as Permissions;
const reports = (level: ReportLevel, ...hidden: Report[]) =>
  Object.fromEntries(REPORT_KEYS.map((key) => [key, hidden.includes(key) ? "hidden" : level])) as Reports;

/** Where each role starts. The owner can then change anything for one person. */
export const ROLE_DEFAULTS: Record<TeamRole, { permissions: Permissions; reports: Reports }> = {
  portfolio_manager: { permissions: permissions(...PERMISSION_KEYS), reports: reports("download", "fees") },
  officer: {
    permissions: permissions("units", "leases", "maintenance", "shortlets", "hotels", "message_tenants", "record_money"),
    reports: reports("view", "income", "landlords", "fees"),
  },
  viewer: { permissions: permissions(), reports: reports("view", "landlords", "fees") },
};

/** Sent with a staff member's own account, so the screens know what to show. */
export type TeamAccess = { role: TeamRole; permissions: Permissions; reports: Reports; confirmLimit: string; companyId: string; companyName: string };
