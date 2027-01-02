import { useQuery } from "@tanstack/react-query";
import { useAccess } from "@/hooks/use-auth";
import { opens, type Access } from "@/lib/access";
import { lagosDate, type RentFrequency } from "@shared/rent";
import type { Answers, ApplicationStatus, CheckKind, CheckResult, FileKind } from "@shared/application";
import type { MaintenanceRequest, Property, Unit } from "@shared/schema";
import type { Tone } from "@/components/app/ui";

/** One rent that is or was due, from /api/rent-schedule. */
export type RentRow = {
  key: string; instalmentId: string | null; leaseId: string; tenantId: string; tenantName: string; propertyId: string; propertyName: string; unitId: string; unitNumber: string;
  dueDate: string; period: string; amount: string; paid: string; pending: string; remaining: string; status: "paid" | "overdue" | "part_paid" | "due" | "cancelled";
};
/** From /api/tenants. Someone without a unit has nothing after the phone number. */
export type TenantRow = {
  id: string; name: string; email: string; phone: string | null; profilePhotoUrl: string | null; kycStatus?: string;
  unitId: string | null; unitNumber: string | null; floor: string | null; rentAmount: string | null; rentFrequency: RentFrequency | null; leaseStart: string | null; leaseEnd: string | null;
  propertyId: string | null; propertyName: string | null; propertyAddress: string | null;
};
export type Repair = MaintenanceRequest & { assigneeName?: string | null };
/** A repair given to the person signed in, with where it is. */
export type Job = MaintenanceRequest & { propertyName: string; propertyAddress: string; unitNumber: string };
export type PaymentRow = {
  id: string; tenantId: string; unitId: string; amount: string; paidAmount: string | null; paymentMethod: string; status: "pending" | "completed" | "failed"; reference: string | null; period: string;
  paymentDate: string; instalmentId: string | null; isDemo: boolean; reversedAt: string | null; reversalReason: string | null;
};

/** A unit, and whether it is kept for someone being checked. */
export type HeldUnit = Unit & { held?: boolean };
/** Someone being checked before they become a tenant, from /api/applications. */
export type Applicant = {
  id: string; status: ApplicationStatus; name: string; email: string; phone: string | null; propertyId: string; propertyName: string; unitId: string; unitNumber: string;
  startDate: string; endDate: string | null; rentAmount: string; rentFrequency: RentFrequency; depositAmount: string | null;
  createdAt: string; started: boolean; submittedAt: string | null; decidedAt: string | null; linkExpiresAt: string; tenantId: string | null; reviewRequestedAt: string | null;
  checks: { kind: CheckKind; result: CheckResult | null }[];
};
export type ApplicantDetail = Applicant & {
  answers: Answers; consentAt: string | null; requestNote: string | null; correctionsLeft: number; files: { id: string; kind: FileKind; contentType: string; size: number }[];
  found: { kind: CheckKind; result: CheckResult; details: Record<string, any>; note: string | null; by: string | null; at: string }[];
  identity: { service: boolean; status: string | null }; decidedBy: string | null; decisionReason: string | null; overrideReason: string | null; reviewMessage: string | null; deletedOn: string | null;
};
export const useApplicants = () => useQuery<Applicant[]>({ queryKey: ["/api/applications"], enabled: opens(useAccess(), "/applicants") });
export const isReady = (row: Applicant) => row.status === "submitted" && row.checks.every((check) => check.result);
/** Where an application stands, in words. */
export function applicantState(row: Applicant): { label: string; tone: Tone } {
  const states: Record<ApplicationStatus, { label: string; tone: Tone }> = { submitted: { label: isReady(row) ? "Ready to decide" : "To check", tone: "due" }, invited: row.started ? { label: "Filling it in", tone: "info" } : { label: "Invited", tone: "info" }, changes: { label: "Asked for more", tone: "info" }, approved: { label: "Approved", tone: "good" },
    rejected: row.reviewRequestedAt ? { label: "Asked you to look again", tone: "due" } : { label: "Turned down", tone: "quiet" }, cancelled: { label: "Cancelled", tone: "quiet" }, expired: { label: "Ran out of time", tone: "quiet" } };
  return states[row.status];
}

const byName = (rows: Property[]) => [...rows].sort((a, b) => a.name.localeCompare(b.name));
export const useProperties = () => useQuery<Property[]>({ queryKey: ["/api/properties"], select: byName });
export const useTenants = () => useQuery<TenantRow[]>({ queryKey: ["/api/tenants"] });
export const useRent = () => useQuery<RentRow[]>({ queryKey: ["/api/rent-schedule"], enabled: opens(useAccess(), "/rent-schedule") });
export const useRepairs = () => useQuery<Repair[]>({ queryKey: ["/api/maintenance"], enabled: opens(useAccess(), "/maintenance") });
/** The same address, for the person doing the work. */
export const useJobs = () => useQuery<Job[]>({ queryKey: ["/api/maintenance"] });

/** How a rent stands, in words. Money waiting to be checked doesn't count as paid yet. */
export function rentState(row: RentRow): { id: "paid" | "overdue" | "pending" | "partial" | "due" | "ended"; label: string; tone: Tone } {
  const left = Number(row.remaining), part = Number(row.paid) > 0;
  if (row.status === "paid") return { id: "paid", label: "Paid", tone: "good" };
  if (row.status === "cancelled") return { id: "ended", label: "Lease ended", tone: "quiet" };
  if (Number(row.pending) >= left) return { id: "pending", label: "Pending", tone: "due" };
  if (row.status === "overdue") return { id: "overdue", label: part ? "Part paid, overdue" : "Overdue", tone: "bad" };
  if (part) return { id: "partial", label: "Part paid", tone: "due" };
  return row.dueDate <= lagosDate() ? { id: "due", label: "Due today", tone: "due" } : { id: "due", label: "Coming up", tone: "quiet" };
}
/** What is left once money waiting to be checked is taken off. */
export const stillOwed = (row: RentRow) => Math.max(0, Number(row.remaining) - Number(row.pending));
export const canRecord = (row: RentRow, access: Access) => access.can("record_money") && stillOwed(row) > 0 && (!!row.instalmentId || Number(row.paid) === 0);
export const total = (rows: RentRow[], of: (row: RentRow) => string | number) => rows.reduce((sum, row) => sum + Number(of(row)), 0);

export const isOpenRepair = (row: { status: string }) => row.status !== "completed" && row.status !== "closed";
const RANK = { high: 0, medium: 1, low: 2 };
/** Most urgent first, then the longest waiting. */
export const byUrgency = (a: MaintenanceRequest, b: MaintenanceRequest) => RANK[a.priority] - RANK[b.priority] || String(a.createdAt).localeCompare(String(b.createdAt));
export const PRIORITY: Record<MaintenanceRequest["priority"], { label: string; tone: Tone }> = { high: { label: "Urgent", tone: "bad" }, medium: { label: "Normal", tone: "due" }, low: { label: "Low", tone: "quiet" } };
export const REPAIR_STATUS: Record<MaintenanceRequest["status"], { label: string; tone: Tone }> = {
  open: { label: "New", tone: "due" }, scheduled: { label: "Scheduled", tone: "info" }, in_progress: { label: "In progress", tone: "info" }, completed: { label: "Done", tone: "good" }, closed: { label: "Closed", tone: "quiet" },
};
/** Overdue rents put together by lease, the longest overdue first. */
export const overdueByLease = (rows: RentRow[]) => {
  const leases = new Map<string, RentRow[]>();
  for (const row of rows.filter((item) => rentState(item).id === "overdue").sort((a, b) => a.dueDate.localeCompare(b.dueDate))) leases.set(row.leaseId, [...(leases.get(row.leaseId) ?? []), row]);
  return Array.from(leases.values());
};
