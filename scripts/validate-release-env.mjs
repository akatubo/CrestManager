const value = process.env.INTEGRATION_TEST_DATABASE_URL;

if (!value?.trim()) {
  console.error(
    "INTEGRATION_TEST_DATABASE_URL is required and must point to the dedicated integration database.",
  );
  process.exit(1);
}

try {
  const url = new URL(value);
  const supportedProtocol = url.protocol === "postgres:" || url.protocol === "postgresql:";

  if (!supportedProtocol || !url.hostname || url.pathname === "" || url.pathname === "/") {
    throw new Error("unsupported database URL");
  }
} catch {
  console.error(
    "INTEGRATION_TEST_DATABASE_URL must be a valid PostgreSQL connection URL for the dedicated integration database.",
  );
  process.exit(1);
}