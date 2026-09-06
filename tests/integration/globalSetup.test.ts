import { describe, expect, it, vi } from "vitest";
import {
  verifyReleaseDatabaseBoundary,
  verifyReleaseSchemaOwnership,
} from "./globalSetup";

const integrationDatabaseUrl =
  "postgresql://integration_role:integration-secret@integration.example.test/integration";
const applicationDatabaseUrl =
  "postgresql://application_role:application-secret@app.example.test/application";

type FakePool = {
  query: ReturnType<typeof vi.fn>;
  end: ReturnType<typeof vi.fn>;
};

function fakePool(
  query: (text: string) => Promise<{ rows: unknown[] }>,
): FakePool {
  return {
    query: vi.fn(query),
    end: vi.fn().mockResolvedValue(undefined),
  };
}

function expectSafeFailure(error: unknown, expectedMessage: string) {
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).message).toBe(expectedMessage);
  expect((error as Error).message).not.toContain(integrationDatabaseUrl);
  expect((error as Error).message).not.toContain(applicationDatabaseUrl);
  expect((error as Error).message).not.toContain("integration-secret");
  expect((error as Error).message).not.toContain("application-secret");
}

describe("release database boundary checks", () => {
  it("requires the application URL", async () => {
    await expect(
      verifyReleaseDatabaseBoundary(integrationDatabaseUrl, undefined),
    ).rejects.toThrow(
      "Release validation requires DATABASE_URL so it can verify that the integration role cannot access the application database.",
    );
  });

  it("creates and drops a schema owned by the integration role", async () => {
    const pool = fakePool(async () => ({ rows: [] }));

    await verifyReleaseSchemaOwnership(pool, "integration_probe_test");

    expect(pool.query).toHaveBeenNthCalledWith(
      1,
      'CREATE SCHEMA "integration_probe_test"',
    );
    expect(pool.query).toHaveBeenNthCalledWith(
      2,
      'DROP SCHEMA "integration_probe_test"',
    );
    expect(pool.end).not.toHaveBeenCalled();
  });

  it("fails generically when the integration role is denied at the application boundary", async () => {
    const applicationProbe = fakePool(async () => ({
      rows: [{ table_name: "properties" }],
    }));
    const integrationProbe = fakePool(async () => {
      throw new Error(`permission denied for ${applicationDatabaseUrl}`);
    });
    const poolFactory = vi
      .fn()
      .mockReturnValueOnce(applicationProbe)
      .mockReturnValueOnce(integrationProbe);

    let failure: unknown;
    try {
      await verifyReleaseDatabaseBoundary(
        integrationDatabaseUrl,
        applicationDatabaseUrl,
        poolFactory,
      );
    } catch (error) {
      failure = error;
    }
    expectSafeFailure(
      failure,
      "Release validation could not verify the integration role's application boundary.",
    );
    expect(poolFactory).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ connectionString: applicationDatabaseUrl }),
    );
    expect(poolFactory).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ connectionString: integrationDatabaseUrl }),
    );
  });

  it("fails generically when the integration role can see application tables", async () => {
    const applicationProbe = fakePool(async () => ({
      rows: [{ table_name: "properties" }],
    }));
    const integrationProbe = fakePool(async () => ({
      rows: [{ table_name: "properties" }],
    }));
    const poolFactory = vi
      .fn()
      .mockReturnValueOnce(applicationProbe)
      .mockReturnValueOnce(integrationProbe);

    let failure: unknown;
    try {
      await verifyReleaseDatabaseBoundary(
        integrationDatabaseUrl,
        applicationDatabaseUrl,
        poolFactory,
      );
    } catch (error) {
      failure = error;
    }

    expectSafeFailure(
      failure,
      "Release validation found public.properties through the integration credentials; use a database with no application tables.",
    );
    expect(applicationProbe.end).toHaveBeenCalledOnce();
    expect(integrationProbe.end).toHaveBeenCalledOnce();
  });
});