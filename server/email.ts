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
