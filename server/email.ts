import { deliverEmail, isEmailConfigured } from "./mailer.js";
import { TEAM_ROLES, type TeamRole } from "../shared/team.js";

export type InviteRole = "landlord" | "maintenance_staff" | "tenant" | TeamRole;

const roleLabels: Record<InviteRole, string> = {
  landlord: "property owner",
  maintenance_staff: "maintenance staff",
  tenant: "tenant",
  portfolio_manager: TEAM_ROLES.portfolio_manager.toLowerCase(),
  officer: "property officer",
  viewer: "viewer",
};

interface SendInviteEmailInput {
  to: string;
  name: string;
  role: InviteRole;
  temporaryPassword: string;
  invitedByName: string;
  propertyName?: string;
}

/**
 * Send a one-time-password invite email. Never throws — account
 * creation must succeed regardless of email provider issues; callers should
 * keep returning the temporary password as a fallback when `sent` is false.
 */
export async function sendInviteEmail(input: SendInviteEmailInput): Promise<{ sent: boolean }> {
  if (!isEmailConfigured()) {
    return { sent: false };
  }

  const roleLabel = roleLabels[input.role];
  const subject = `You've been invited to CrestManager as a ${roleLabel}`;
  const text = [
    `Hi ${input.name},`,
    "",
    `${input.invitedByName} has invited you to CrestManager${input.propertyName ? ` for ${input.propertyName}` : ""} as a ${roleLabel}.`,
    "",
    "Sign in with:",
    `  Email: ${input.to}`,
    `  Temporary password: ${input.temporaryPassword}`,
    "",
    "Please sign in and change your password as soon as possible.",
  ].join("\n");

  try {
    await deliverEmail({ to: input.to, subject, text });
    return { sent: true };
  } catch (error) {
    console.error("Failed to send invite email (Resend):", error);
    return { sent: false };
  }
}

/** Public address of the app, for links in emails. Never derived from request headers. */
export function appBaseUrl(): string | null {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.NODE_ENV !== "production") return `http://localhost:${process.env.PORT || "5000"}`;
  return null;
}

/** Email an alert that is also in the app. Never throws, for the same reason as invites. */
export async function sendAlertEmail(input: { to: string; name: string; title: string; message: string }): Promise<void> {
  if (!isEmailConfigured()) return;
  const baseUrl = appBaseUrl();
  const text = [
    `Hi ${input.name},`,
    "",
    input.message,
    "",
    ...(baseUrl ? [`See it in CrestManager: ${baseUrl}/notifications`, ""] : []),
    "To stop these emails, open Settings in CrestManager and turn off Email under Alerts.",
  ].join("\n");
  try {
    await deliverEmail({ to: input.to, subject: input.title, text });
  } catch (error) {
    console.error("Failed to send alert email (Resend):", (error as Error).message);
  }
}

/** Send a password reset link. Never throws, for the same reason as invites. */
export async function sendPasswordResetEmail(input: { to: string; name: string; token: string }): Promise<{ sent: boolean }> {
  const baseUrl = appBaseUrl();
  if (!isEmailConfigured() || !baseUrl) {
    console.error("Password reset email not sent: RESEND_API_KEY, EMAIL_FROM and APP_URL must be set.");
    return { sent: false };
  }
  // The token is in the fragment, so it never reaches server logs or referrers.
  const text = [
    `Hi ${input.name},`,
    "",
    "Someone asked to reset the password for your CrestManager account. To choose a new one, open:",
    "",
    `${baseUrl}/reset-password#token=${input.token}`,
    "",
    "The link works once and expires in 1 hour. If you didn't ask for this, ignore this email; your password hasn't changed.",
  ].join("\n");
  try {
    // Keep click tracking off for this domain in Resend (the default): it would
    // rewrite the link through a third party.
    await deliverEmail({ to: input.to, subject: "Reset your CrestManager password", text });
    return { sent: true };
  } catch (error) {
    console.error("Failed to send password reset email (Resend):", error);
    return { sent: false };
  }
}

/** Email someone who is applying for a home and has no account yet. Never throws, for the same reason as invites. */
export async function sendApplicantEmail(input: { to: string; name: string; subject: string; lines: string[] }): Promise<{ sent: boolean }> {
  if (!isEmailConfigured()) return { sent: false };
  try {
    await deliverEmail({ to: input.to, subject: input.subject, text: [`Hi ${input.name},`, "", ...input.lines].join("\n") });
    return { sent: true };
  } catch (error) {
    console.error("Failed to send applicant email (Resend):", (error as Error).message);
    return { sent: false };
  }
}
