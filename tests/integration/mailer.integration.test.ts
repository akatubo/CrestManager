import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverEmail, isEmailConfigured } from "../../server/mailer";

const fetchMock = vi.fn();
const message = { to: "tenant@integration.invalid", subject: "Hello", text: "Body" };

beforeEach(() => {
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("EMAIL_FROM", "CrestManager <no-reply@integration.invalid>");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Resend delivery", () => {
  it("sends the message in the form Resend expects", async () => {
    fetchMock.mockResolvedValue(new Response('{"id":"1"}', { status: 200 }));
    await deliverEmail(message);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer test-key", "Content-Type": "application/json" });
    expect(init.headers["User-Agent"]).toBeTruthy();
    expect(JSON.parse(init.body)).toEqual({ from: "CrestManager <no-reply@integration.invalid>", ...message });
  });

  it("reports a refusal without exposing the key", async () => {
    fetchMock.mockResolvedValue(new Response("domain is not verified", { status: 403 }));
    const error = await deliverEmail(message).catch((e: Error) => e);
    expect(String(error)).toContain("403");
    expect(String(error)).toContain("domain is not verified");
    expect(String(error)).not.toContain("test-key");
  });

  it("is off, and sends nothing, when a setting is missing", async () => {
    vi.stubEnv("EMAIL_FROM", "");
    expect(isEmailConfigured()).toBe(false);
    await expect(deliverEmail(message)).rejects.toThrow("must be set");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
