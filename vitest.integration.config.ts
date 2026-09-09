import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
    },
  },
  test: {
    include: ["tests/integration/**/*.test.ts"],
    globalSetup: ["tests/integration/globalSetup.ts"],
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 30_000,
    env: {
      NODE_ENV: "test",
      // This is an ephemeral test-only signing value, never a deployment secret.
      SESSION_SECRET: "integration-test-session-only",
      // Fake SendGrid config so isEmailConfigured() is true in tests; the
      // "@sendgrid/mail" module itself is mocked, so no real key is needed.
      SENDGRID_API_KEY: "integration-test-sendgrid-key",
      SENDGRID_FROM_EMAIL: "invites@integration.invalid",
    },
  },
});