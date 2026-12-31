import sgMail from "@sendgrid/mail";

const apiKey = process.env.SENDGRID_API_KEY;
const fromEmail = process.env.SENDGRID_FROM_EMAIL;

if (apiKey) {
  sgMail.setApiKey(apiKey);
}

/** True only when both SendGrid env vars are set — callers fall back to manual sharing otherwise. */
export function isEmailConfigured(): boolean {
  return Boolean(apiKey && fromEmail);
}

export type InviteRole = "landlord" | "maintenance_staff" | "tenant";

const roleLabels: Record<InviteRole, string> = {
  landlord: "property owner",
  maintenance_staff: "maintenance staff",
  tenant: "tenant",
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
 * Send a one-time-password invite email via SendGrid. Never throws — account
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
    await sgMail.send({ to: input.to, from: fromEmail!, subject, text });
    return { sent: true };
  } catch (error) {
    console.error("Failed to send invite email via SendGrid:", error);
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

/** Send a password reset link. Never throws, for the same reason as invites. */
export async function sendPasswordResetEmail(input: { to: string; name: string; token: string }): Promise<{ sent: boolean }> {
  const baseUrl = appBaseUrl();
  if (!isEmailConfigured() || !baseUrl) {
    console.error("Password reset email not sent: SENDGRID_API_KEY, SENDGRID_FROM_EMAIL and APP_URL must be set.");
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
    await sgMail.send({
      to: input.to,
      from: fromEmail!,
      subject: "Reset your CrestManager password",
      text,
      // Click tracking would rewrite the link through a third party.
      trackingSettings: { clickTracking: { enable: false, enableText: false } },
    });
    return { sent: true };
  } catch (error) {
    console.error("Failed to send password reset email via SendGrid:", error);
    return { sent: false };
  }
}
