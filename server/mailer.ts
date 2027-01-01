const RESEND_URL = "https://api.resend.com/emails";
const TIMEOUT_MS = 10_000;

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/** True only when both email settings are present. */
export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
}

/** Send one plain-text email through Resend. Throws if Resend doesn't accept it. */
export async function deliverEmail(message: EmailMessage): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from) throw new Error("RESEND_API_KEY and EMAIL_FROM must be set.");

  const send = () => fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      // Resend rejects requests that have no User-Agent.
      "User-Agent": "crestmanager/1.0",
    },
    body: JSON.stringify({ from, to: message.to, subject: message.subject, text: message.text }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let response = await send();
  // Resend only takes a few a second, and one event can alert several people.
  for (let tries = 0; response.status === 429 && tries < 2; tries++) {
    await new Promise((resolve) => setTimeout(resolve, 1000 + Math.random() * 1000));
    response = await send();
  }
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`Resend refused the email (${response.status}): ${detail}`);
  }
}
