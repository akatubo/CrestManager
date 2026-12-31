import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const guardScript = join(projectRoot, "scripts", "validate-release-env.mjs");
const manifestCheckScript = join(
  projectRoot,
  "scripts",
  "check-release-manifests.mjs",
);
const postMergeScript = join(projectRoot, "scripts", "post-merge.sh");
const dedicatedDatabaseUrl =
  "postgresql://integration_role:integration-secret@integration.example.test/integration";

function runGuard(integrationDatabaseUrl) {
  const env = { ...process.env };
  delete env.INTEGRATION_TEST_DATABASE_URL;

  if (integrationDatabaseUrl !== undefined) {
    env.INTEGRATION_TEST_DATABASE_URL = integrationDatabaseUrl;
  }

  return spawnSync(process.execPath, [guardScript], {
    cwd: projectRoot,
    encoding: "utf8",
    env,
  });
}

test("rejects a missing dedicated integration database URL", () => {
  const result = runGuard();

  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /INTEGRATION_TEST_DATABASE_URL is required and must point to the dedicated integration database/,
  );
});

test("rejects malformed or non-PostgreSQL integration database URLs", () => {
  for (const value of [
    "not-a-url",
    "mysql://integration.example.test/integration",
    "postgresql://integration.example.test/",
    "postgresql:///integration",
  ]) {
    const result = runGuard(value);

    assert.equal(result.status, 1, `expected ${value} to be rejected`);
    assert.match(
      result.stderr,
      /INTEGRATION_TEST_DATABASE_URL must be a valid PostgreSQL connection URL/,
    );
  }
});

test("accepts a valid dedicated integration database URL", () => {
  const result = runGuard(dedicatedDatabaseUrl);

  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
});

function runManifestCheckWithFiles(
  temporaryDirectory,
  { packageContents, lockfileContents },
) {
  if (packageContents !== undefined) {
    writeFileSync(join(temporaryDirectory, "package.json"), packageContents);
  }
  if (lockfileContents !== undefined) {
    writeFileSync(
      join(temporaryDirectory, "package-lock.json"),
      lockfileContents,
    );
  }

  return spawnSync(process.execPath, [manifestCheckScript], {
    cwd: temporaryDirectory,
    encoding: "utf8",
  });
}

function runManifestCheck(temporaryDirectory, packageManifest, lockfile) {
  return runManifestCheckWithFiles(temporaryDirectory, {
    packageContents: JSON.stringify(packageManifest),
    lockfileContents: JSON.stringify(lockfile),
  });
}

test("rejects missing or malformed package.json with actionable guidance", () => {
  const lockfile = {
    name: "release-test",
    version: "1.0.0",
    lockfileVersion: 3,
    packages: {
      "": {
        name: "release-test",
        version: "1.0.0",
      },
    },
  };

  for (const [description, packageContents] of [
    ["missing", undefined],
    ["malformed", '{"name":'],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), `release-${description}-package-manifest-test-`),
    );

    try {
      const result = runManifestCheckWithFiles(temporaryDirectory, {
        packageContents,
        lockfileContents: JSON.stringify(lockfile),
      });

      assert.equal(result.status, 1);
      assert.match(result.stderr, /package\.json is missing or invalid/);
      assert.match(
        result.stderr,
        /regenerate package-lock\.json with npm install and commit the updated lockfile/,
      );
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("rejects valid but unusable package.json roots with actionable guidance", () => {
  const lockfile = {
    name: "release-test",
    version: "1.0.0",
    lockfileVersion: 3,
    packages: {
      "": {
        name: "release-test",
        version: "1.0.0",
      },
    },
  };

  for (const [description, packageManifest] of [
    ["null", null],
    ["array", []],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), `release-${description}-package-root-test-`),
    );

    try {
      const result = runManifestCheck(
        temporaryDirectory,
        packageManifest,
        lockfile,
      );

      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        /package\.json is valid JSON but has an unusable root value; expected an object/,
      );
      assert.match(
        result.stderr,
        /regenerate package-lock\.json with npm install and commit the updated lockfile/,
      );
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("rejects missing or malformed package-lock.json with actionable guidance", () => {
  const packageManifest = {
    name: "release-test",
    version: "1.0.0",
  };

  for (const [description, lockfileContents] of [
    ["missing", undefined],
    ["malformed", '{"name":'],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), `release-${description}-lockfile-manifest-test-`),
    );

    try {
      const result = runManifestCheckWithFiles(temporaryDirectory, {
        packageContents: JSON.stringify(packageManifest),
        lockfileContents,
      });

      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        /package-lock\.json is missing or invalid/,
      );
      assert.match(
        result.stderr,
        /regenerate package-lock\.json with npm install and commit the updated lockfile/,
      );
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("accepts supported and future lockfile versions with a packages root entry", () => {
  const packageManifest = {
    name: "release-test",
    version: "1.0.0",
    engines: {
      node: ">=20",
    },
    dependencies: {
      example: "^2.0.0",
    },
  };

  for (const lockfileVersion of [2, 3, 4]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), "release-lockfile-version-test-"),
    );

    try {
      const result = runManifestCheck(temporaryDirectory, packageManifest, {
        name: packageManifest.name,
        version: packageManifest.version,
        lockfileVersion,
        packages: {
          "": packageManifest,
        },
      });

      assert.equal(
        result.status,
        0,
        `expected lockfileVersion ${lockfileVersion} to be accepted: ${result.stderr}`,
      );
      assert.equal(result.stderr, "");
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("rejects missing or malformed lockfile root entries with actionable guidance", () => {
  const packageManifest = {
    name: "release-test",
    version: "1.0.0",
  };
  const malformedLockfiles = [
    {
      name: "release-test",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {},
      expectedMessage: /has no root package entry/,
    },
    {
      name: "release-test",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {
        "": null,
      },
      expectedMessage: /has a malformed root package entry/,
    },
    {
      name: "release-test",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {
        "": [],
      },
      expectedMessage: /has a malformed root package entry/,
    },
    {
      name: "release-test",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: [],
      expectedMessage: /has no usable packages map/,
    },
  ];

  for (const lockfile of malformedLockfiles) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), "release-malformed-lockfile-test-"),
    );

    try {
      const result = runManifestCheck(
        temporaryDirectory,
        packageManifest,
        lockfile,
      );

      assert.equal(result.status, 1);
      assert.match(result.stderr, lockfile.expectedMessage);
      assert.match(
        result.stderr,
        /regenerate package-lock\.json with npm install and commit the updated lockfile/,
      );
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("rejects release manifests that are out of sync", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "release-manifest-mismatch-test-"),
  );

  try {
    writeFileSync(
      join(temporaryDirectory, "package.json"),
      JSON.stringify({
        name: "release-test",
        version: "1.0.0",
        engines: {
          node: ">=20",
        },
        dependencies: {
          example: "^2.0.0",
        },
      }),
    );
    writeFileSync(
      join(temporaryDirectory, "package-lock.json"),
      JSON.stringify({
        name: "release-test",
        version: "1.0.0",
        lockfileVersion: 3,
        packages: {
          "": {
            name: "release-test",
            version: "1.0.0",
            engines: {
              node: ">=18",
            },
            dependencies: {
              example: "^1.0.0",
            },
          },
        },
      }),
    );

    const result = spawnSync(process.execPath, [manifestCheckScript], {
      cwd: temporaryDirectory,
      encoding: "utf8",
    });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /package\.json and package-lock\.json are out of sync/,
    );
    assert.match(
      result.stderr,
      /changed keys: engines\.node, dependencies\.example/,
    );
    assert.match(
      result.stderr,
      /regenerate package-lock\.json with npm install and commit the updated lockfile/,
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("names packages added to or removed from each dependency section", () => {
  for (const dependencySection of [
    "dependencies",
    "optionalDependencies",
    "peerDependencies",
  ]) {
    const packageManifest = {
      name: "release-test",
      version: "1.0.0",
      [dependencySection]: {
        example: "^2.0.0",
      },
    };
    const lockfile = {
      name: "release-test",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {
        "": {
          name: "release-test",
          version: "1.0.0",
          [dependencySection]: {
            example: "^2.0.0",
          },
        },
      },
    };

    for (const [
      description,
      packageDependencies,
      lockfileDependencies,
      packageName,
    ] of [
      [
        "added",
        {
          ...packageManifest[dependencySection],
          "new-package": "^1.0.0",
        },
        lockfile.packages[""][dependencySection],
        "new-package",
      ],
      [
        "removed",
        packageManifest[dependencySection],
        {
          ...lockfile.packages[""][dependencySection],
          "stale-package": "^1.0.0",
        },
        "stale-package",
      ],
    ]) {
      const temporaryDirectory = mkdtempSync(
        join(
          tmpdir(),
          `release-manifest-${dependencySection}-${description}-package-test-`,
        ),
      );

      try {
        const result = runManifestCheck(
          temporaryDirectory,
          {
            ...packageManifest,
            [dependencySection]: packageDependencies,
          },
          {
            ...lockfile,
            packages: {
              "": {
                ...lockfile.packages[""],
                [dependencySection]: lockfileDependencies,
              },
            },
          },
        );

        assert.equal(result.status, 1);
        assert.match(
          result.stderr,
          new RegExp(`changed keys: ${dependencySection}\\.${packageName}`),
        );
        assert.match(
          result.stderr,
          /regenerate package-lock\.json with npm install and commit the updated lockfile/,
        );
      } finally {
        rmSync(temporaryDirectory, { recursive: true, force: true });
      }
    }
  }
});

test("names peers affected by peerDependenciesMeta drift", () => {
  const packageManifest = {
    name: "release-test",
    version: "1.0.0",
    peerDependenciesMeta: {
      "existing-peer": {
        optional: false,
      },
    },
  };
  const lockfile = {
    name: "release-test",
    version: "1.0.0",
    lockfileVersion: 3,
    packages: {
      "": {
        name: "release-test",
        version: "1.0.0",
        peerDependenciesMeta: packageManifest.peerDependenciesMeta,
      },
    },
  };

  for (const [
    description,
    packagePeerDependenciesMeta,
    lockfilePeerDependenciesMeta,
    affectedPeer,
  ] of [
    [
      "added",
      {
        ...packageManifest.peerDependenciesMeta,
        "new-peer": {
          optional: true,
        },
      },
      packageManifest.peerDependenciesMeta,
      "new-peer",
    ],
    [
      "removed",
      packageManifest.peerDependenciesMeta,
      {
        ...lockfile.packages[""].peerDependenciesMeta,
        "stale-peer": {
          optional: true,
        },
      },
      "stale-peer",
    ],
    [
      "changed",
      {
        "existing-peer": {
          optional: true,
        },
      },
      lockfile.packages[""].peerDependenciesMeta,
      "existing-peer",
    ],
    [
      "section-added",
      packageManifest.peerDependenciesMeta,
      undefined,
      "existing-peer",
    ],
    [
      "section-removed",
      undefined,
      lockfile.packages[""].peerDependenciesMeta,
      "existing-peer",
    ],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), `release-peer-dependencies-meta-${description}-test-`),
    );

    try {
      const result = runManifestCheck(
        temporaryDirectory,
        {
          ...packageManifest,
          peerDependenciesMeta: packagePeerDependenciesMeta,
        },
        {
          ...lockfile,
          packages: {
            "": {
              ...lockfile.packages[""],
              peerDependenciesMeta: lockfilePeerDependenciesMeta,
            },
          },
        },
      );

      assert.equal(result.status, 1);
      assert.match(result.stderr, /peerDependenciesMeta/);
      assert.match(
        result.stderr,
        new RegExp(`changed keys: peerDependenciesMeta\\.${affectedPeer}`),
      );
      assert.match(
        result.stderr,
        /regenerate package-lock\.json with npm install and commit the updated lockfile/,
      );
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("names bundled dependencies added to or removed from the manifest", () => {
  const packageManifest = {
    name: "release-test",
    version: "1.0.0",
    bundleDependencies: ["existing-package"],
  };
  const lockfile = {
    name: "release-test",
    version: "1.0.0",
    lockfileVersion: 3,
    packages: {
      "": {
        name: "release-test",
        version: "1.0.0",
        bundleDependencies: packageManifest.bundleDependencies,
      },
    },
  };

  for (const [
    description,
    packageBundleDependencies,
    lockfileBundleDependencies,
    affectedPackage,
  ] of [
    [
      "added",
      [...packageManifest.bundleDependencies, "new-package"],
      packageManifest.bundleDependencies,
      "new-package",
    ],
    [
      "removed",
      packageManifest.bundleDependencies,
      [...lockfile.packages[""].bundleDependencies, "stale-package"],
      "stale-package",
    ],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), `release-bundle-dependencies-${description}-test-`),
    );

    try {
      const result = runManifestCheck(
        temporaryDirectory,
        {
          ...packageManifest,
          bundleDependencies: packageBundleDependencies,
        },
        {
          ...lockfile,
          packages: {
            "": {
              ...lockfile.packages[""],
              bundleDependencies: lockfileBundleDependencies,
            },
          },
        },
      );

      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        new RegExp(`changed keys: bundleDependencies\\.${affectedPackage}`),
      );
      assert.match(
        result.stderr,
        /regenerate package-lock\.json with npm install and commit the updated lockfile/,
      );
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("summarizes large changed-key sets in deterministic order", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "release-manifest-large-mismatch-test-"),
  );
  const packageDependencies = Object.fromEntries(
    Array.from({ length: 15 }, (_, index) => [
      `package-${String(index + 1).padStart(2, "0")}`,
      "^2.0.0",
    ]).reverse(),
  );
  const lockfileDependencies = Object.fromEntries(
    Object.keys(packageDependencies).map((packageName) => [
      packageName,
      "^1.0.0",
    ]),
  );
  const packageManifest = {
    name: "release-test",
    version: "1.0.0",
    engines: {
      node: ">=20",
    },
    dependencies: packageDependencies,
  };
  const lockfile = {
    name: "release-test",
    version: "1.0.0",
    lockfileVersion: 3,
    packages: {
      "": {
        name: "release-test",
        version: "1.0.0",
        engines: {
          node: ">=18",
        },
        dependencies: lockfileDependencies,
      },
    },
  };

  try {
    const result = runManifestCheck(
      temporaryDirectory,
      packageManifest,
      lockfile,
    );

    assert.equal(result.status, 1);
    assert.equal(
      result.stderr,
      [
        "post-merge: package.json and package-lock.json are out of sync (engines, dependencies differ; changed keys: engines.node, dependencies.package-01, dependencies.package-02, dependencies.package-03, dependencies.package-04, dependencies.package-05, dependencies.package-06, dependencies.package-07, dependencies.package-08, dependencies.package-09, ... (+6 more))",
        "post-merge: regenerate package-lock.json with npm install and commit the updated lockfile",
        "",
      ].join("\n"),
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("maps the dedicated URL for the release validation child process", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "release-env-test-"),
  );
  const fakeNpmDirectory = join(temporaryDirectory, "bin");
  const captureFile = join(temporaryDirectory, "environment.txt");
  const fakeNpmPath = join(fakeNpmDirectory, "npm");

  try {
    const mkdirScript = `mkdir -p "${fakeNpmDirectory}"`;
    const mkdirResult = spawnSync("sh", ["-c", mkdirScript], {
      cwd: projectRoot,
      encoding: "utf8",
    });
    assert.equal(mkdirResult.status, 0);

    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
printf 'external=%s\\napplication=%s\\nrelease=%s\\n' "$EXTERNAL_DATABASE_URL" "$APPLICATION_DATABASE_URL" "$RELEASE_VALIDATION" > "$RELEASE_ENV_CAPTURE_FILE"
`,
      { mode: 0o755 },
    );

    const npmPath = execFileSync("which", ["npm"], {
      encoding: "utf8",
    }).trim();
    const env = {
      ...process.env,
      DATABASE_URL: "postgresql://database-role:secret@database.example.test/database",
      EXTERNAL_DATABASE_URL:
        "postgresql://application-role:secret@app.example.test/application",
      INTEGRATION_TEST_DATABASE_URL: dedicatedDatabaseUrl,
      RELEASE_ENV_CAPTURE_FILE: captureFile,
      PATH: `${fakeNpmDirectory}:${process.env.PATH}`,
    };
    delete env.APPLICATION_DATABASE_URL;

    const result = spawnSync(npmPath, ["run", "validate:release"], {
      cwd: projectRoot,
      encoding: "utf8",
      env,
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      readFileSync(captureFile, "utf8"),
      [
        `external=${dedicatedDatabaseUrl}`,
        "application=postgresql://application-role:secret@app.example.test/application",
        "release=1",
        "",
      ].join("\n"),
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge validation picks up a rotated dedicated URL without changing the application URL", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-env-test-"),
  );
  const fakeNpmDirectory = join(temporaryDirectory, "bin");
  const captureFile = join(temporaryDirectory, "environment.txt");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeNpmDirectory, "node");
  const fakeNpmPath = join(fakeNpmDirectory, "npm");
  const applicationDatabaseUrl =
    "postgresql://application-role:secret@app.example.test/application";

  try {
    const mkdirResult = spawnSync("mkdir", ["-p", fakeNpmDirectory], {
      cwd: projectRoot,
      encoding: "utf8",
    });
    assert.equal(mkdirResult.status, 0);

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exit 0
fi
if [ "$1" = "scripts/validate-release-env.mjs" ]; then
  printf 'validator\\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected node command: %s\\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  printf 'dependency-install\\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
if [ "$1" = "run" ] && [ "$2" = "validate:release" ]; then
  printf 'release-validation\\n' >> "$POST_MERGE_EVENTS_FILE"
  printf 'external=%s\\napplication=%s\\nrelease=%s\\n' "$EXTERNAL_DATABASE_URL" "$APPLICATION_DATABASE_URL" "$RELEASE_VALIDATION" > "$RELEASE_ENV_CAPTURE_FILE"
  exit 0
fi
printf 'unexpected npm command: %s\\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      DATABASE_URL: applicationDatabaseUrl,
      EXTERNAL_DATABASE_URL: applicationDatabaseUrl,
      INTEGRATION_TEST_DATABASE_URL: dedicatedDatabaseUrl,
      POST_MERGE_EVENTS_FILE: eventsFile,
      RELEASE_ENV_CAPTURE_FILE: captureFile,
      PATH: `${fakeNpmDirectory}:${process.env.PATH}`,
    };
    delete env.APPLICATION_DATABASE_URL;
    delete env.RELEASE_VALIDATION;

    const result = spawnSync("bash", [postMergeScript], {
      cwd: projectRoot,
      encoding: "utf8",
      env,
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      readFileSync(eventsFile, "utf8"),
      ["validator", "dependency-install", "release-validation", ""].join("\n"),
    );
    assert.equal(
      readFileSync(captureFile, "utf8"),
      [
        `external=${dedicatedDatabaseUrl}`,
        `application=${applicationDatabaseUrl}`,
        "release=",
        "",
      ].join("\n"),
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup stops before installing dependencies when validation fails", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-validation-failure-test-"),
  );
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync("mkdir", ["-p", fakeBinDirectory], {
      cwd: projectRoot,
      encoding: "utf8",
    });
    assert.equal(mkdirResult.status, 0);

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exit 0
fi
if [ "$1" = "scripts/validate-release-env.mjs" ]; then
  printf 'validator\\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 1
fi
printf 'unexpected node command: %s\\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
printf 'dependency-install\\n' >> "$POST_MERGE_EVENTS_FILE"
exit 0
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      INTEGRATION_TEST_DATABASE_URL: "not-a-valid-integration-url",
      POST_MERGE_EVENTS_FILE: eventsFile,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };

    const result = spawnSync("bash", [postMergeScript], {
      cwd: projectRoot,
      encoding: "utf8",
      env,
    });

    assert.equal(result.status, 1);
    assert.equal(readFileSync(eventsFile, "utf8"), "validator\n");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup fails clearly before release validation when npm is unavailable", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-missing-npm-test-"),
  );
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");

  try {
    const mkdirResult = spawnSync("mkdir", ["-p", fakeBinDirectory], {
      cwd: projectRoot,
      encoding: "utf8",
    });
    assert.equal(mkdirResult.status, 0);
    const bashPath = execFileSync("which", ["bash"], {
      encoding: "utf8",
    }).trim();

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
printf 'unexpected node command: %s\\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(eventsFile, "");

    const env = {
      ...process.env,
      POST_MERGE_EVENTS_FILE: eventsFile,
      PATH: fakeBinDirectory,
    };

    const result = spawnSync(bashPath, [postMergeScript], {
      cwd: projectRoot,
      encoding: "utf8",
      env,
    });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /npm executable is required but was not found on PATH/,
    );
    assert.equal(result.stdout, "");
    assert.equal(readFileSync(eventsFile, "utf8"), "");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup fails clearly before release validation when Node.js is unavailable", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-missing-node-test-"),
  );
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync("mkdir", ["-p", fakeBinDirectory], {
      cwd: projectRoot,
      encoding: "utf8",
    });
    assert.equal(mkdirResult.status, 0);

    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
printf 'unexpected npm command: %s\\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(eventsFile, "");
    const bashPath = execFileSync("which", ["bash"], {
      encoding: "utf8",
    }).trim();

    const env = {
      ...process.env,
      POST_MERGE_EVENTS_FILE: eventsFile,
      PATH: fakeBinDirectory,
    };

    const result = spawnSync(bashPath, [postMergeScript], {
      cwd: projectRoot,
      encoding: "utf8",
      env,
    });

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /Node\.js executable is required but was not found on PATH/,
    );
    assert.equal(result.stdout, "");
    assert.equal(readFileSync(eventsFile, "utf8"), "");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup rejects unsupported runtimes before validation or installation", () => {
  for (const {
    nodeVersion,
    npmVersion,
    expectedMessage,
  } of [
    {
      nodeVersion: "v18.20.0",
      npmVersion: "10.8.2",
      expectedMessage:
        /Node\.js v18\.20\.0 is unsupported; Node\.js >=20\.0\.0 is required/,
    },
    {
      nodeVersion: "v20.20.0",
      npmVersion: "9.9.0",
      expectedMessage:
        /npm 9\.9\.0 is unsupported; npm >=10\.0\.0 is required/,
    },
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), "post-merge-unsupported-runtime-test-"),
    );
    const fakeBinDirectory = join(temporaryDirectory, "bin");
    const eventsFile = join(temporaryDirectory, "events.txt");
    const fakeNodePath = join(fakeBinDirectory, "node");
    const fakeNpmPath = join(fakeBinDirectory, "npm");

    try {
      const mkdirResult = spawnSync("mkdir", ["-p", fakeBinDirectory], {
        cwd: projectRoot,
        encoding: "utf8",
      });
      assert.equal(mkdirResult.status, 0);

      writeFileSync(
        fakeNodePath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' "$FAKE_NODE_VERSION"
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exit 0
fi
printf 'unexpected node command: %s\\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );
      writeFileSync(
        fakeNpmPath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '%s\\n' "$FAKE_NPM_VERSION"
  exit 0
fi
printf 'unexpected npm command: %s\\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );
      writeFileSync(eventsFile, "");

      const env = {
        ...process.env,
        FAKE_NODE_VERSION: nodeVersion,
        FAKE_NPM_VERSION: npmVersion,
        POST_MERGE_EVENTS_FILE: eventsFile,
        PATH: `${fakeBinDirectory}:${process.env.PATH}`,
      };

      const result = spawnSync("bash", [postMergeScript], {
        cwd: projectRoot,
        encoding: "utf8",
        env,
      });

      assert.equal(result.status, 1);
      assert.match(result.stderr, expectedMessage);
      assert.equal(result.stdout, "");
      assert.equal(readFileSync(eventsFile, "utf8"), "");
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("post-merge setup fails clearly when a release manifest is missing", () => {
  for (const [missingFile, presentFile] of [
    ["package.json", "package-lock.json"],
    ["package-lock.json", "package.json"],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), "post-merge-missing-manifest-test-"),
    );
    const checkoutDirectory = join(temporaryDirectory, "checkout");
    const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
    const fakeBinDirectory = join(temporaryDirectory, "bin");
    const eventsFile = join(temporaryDirectory, "events.txt");
    const fakeNodePath = join(fakeBinDirectory, "node");
    const fakeNpmPath = join(fakeBinDirectory, "npm");

    try {
      const mkdirResult = spawnSync(
        "mkdir",
        ["-p", checkoutScriptsDirectory, fakeBinDirectory],
        {
          cwd: projectRoot,
          encoding: "utf8",
        },
      );
      assert.equal(mkdirResult.status, 0);
      writeFileSync(
        join(checkoutScriptsDirectory, "post-merge.sh"),
        readFileSync(postMergeScript),
        { mode: 0o755 },
      );
      writeFileSync(join(checkoutDirectory, presentFile), "{}");
      writeFileSync(eventsFile, "");

      writeFileSync(
        fakeNodePath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );
      writeFileSync(
        fakeNpmPath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
printf 'unexpected npm command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );

      const env = {
        ...process.env,
        POST_MERGE_EVENTS_FILE: eventsFile,
        PATH: `${fakeBinDirectory}:${process.env.PATH}`,
      };

      const result = spawnSync(
        "bash",
        [join(checkoutScriptsDirectory, "post-merge.sh")],
        {
          cwd: temporaryDirectory,
          encoding: "utf8",
          env,
        },
      );

      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        new RegExp(
          `${missingFile.replace(".", "\\.")} is required for release setup`,
        ),
      );
      assert.match(result.stderr, new RegExp(checkoutDirectory));
      assert.equal(result.stdout, "");
      assert.equal(readFileSync(eventsFile, "utf8"), "");
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("post-merge setup fails clearly when the release manifest checker is missing", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-missing-manifest-checker-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory],
      {
        cwd: projectRoot,
        encoding: "utf8",
      },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(join(checkoutDirectory, "package.json"), "{}");
    writeFileSync(join(checkoutDirectory, "package-lock.json"), "{}");
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
printf 'unexpected npm command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      POST_MERGE_EVENTS_FILE: eventsFile,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };
    const result = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /scripts\/check-release-manifests\.mjs is required for release setup/,
    );
    assert.match(result.stderr, /release checkout is incomplete/);
    assert.equal(result.stdout, "");
    assert.equal(readFileSync(eventsFile, "utf8"), "");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup fails clearly when the release manifest checker is unusable", () => {
  for (const [description, createChecker, expectedMessage] of [
    [
      "invalid",
      (checkerPath) => writeFileSync(checkerPath, "const broken = ;\n"),
      /not valid JavaScript; restore the checker in the release checkout/,
    ],
    [
      "not-a-file",
      (checkerPath) => spawnSync("mkdir", ["-p", checkerPath]),
      /is present but cannot be used; repair the release checkout/,
    ],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), `post-merge-unusable-manifest-checker-${description}-test-`),
    );
    const checkoutDirectory = join(temporaryDirectory, "checkout");
    const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
    const checkerPath = join(
      checkoutScriptsDirectory,
      "check-release-manifests.mjs",
    );
    const fakeBinDirectory = join(temporaryDirectory, "bin");
    const eventsFile = join(temporaryDirectory, "events.txt");
    const fakeNodePath = join(fakeBinDirectory, "node");
    const fakeNpmPath = join(fakeBinDirectory, "npm");

    try {
      const mkdirResult = spawnSync(
        "mkdir",
        ["-p", checkoutScriptsDirectory, fakeBinDirectory],
        {
          cwd: projectRoot,
          encoding: "utf8",
        },
      );
      assert.equal(mkdirResult.status, 0);
      writeFileSync(
        join(checkoutScriptsDirectory, "post-merge.sh"),
        readFileSync(postMergeScript),
        { mode: 0o755 },
      );
      writeFileSync(join(checkoutDirectory, "package.json"), "{}");
      writeFileSync(join(checkoutDirectory, "package-lock.json"), "{}");
      writeFileSync(eventsFile, "");
      createChecker(checkerPath);

      writeFileSync(
        fakeNodePath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exec "$REAL_NODE" "$@"
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );
      writeFileSync(
        fakeNpmPath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
printf 'unexpected npm command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );

      const env = {
        ...process.env,
        POST_MERGE_EVENTS_FILE: eventsFile,
        REAL_NODE: process.execPath,
        PATH: `${fakeBinDirectory}:${process.env.PATH}`,
      };
      const result = spawnSync(
        "bash",
        [join(checkoutScriptsDirectory, "post-merge.sh")],
        {
          cwd: temporaryDirectory,
          encoding: "utf8",
          env,
        },
      );

      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        /scripts\/check-release-manifests\.mjs/,
      );
      assert.match(result.stderr, expectedMessage);
      assert.equal(result.stdout, "");
      assert.equal(readFileSync(eventsFile, "utf8"), "");
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("post-merge setup rejects a malformed package-lock.json before installation", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-malformed-lockfile-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory],
      { cwd: projectRoot, encoding: "utf8" },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
      readFileSync(manifestCheckScript),
    );
    writeFileSync(
      join(checkoutDirectory, "package.json"),
      JSON.stringify({
        name: "release-test",
        version: "1.0.0",
      }),
    );
    writeFileSync(join(checkoutDirectory, "package-lock.json"), '{"name":');
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exec "$REAL_NODE" "$@"
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  printf 'dependency-install\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 1
fi
printf 'unexpected npm command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      POST_MERGE_EVENTS_FILE: eventsFile,
      REAL_NODE: process.execPath,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };
    const result = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /package-lock\.json is missing or invalid/,
    );
    assert.match(
      result.stderr,
      /regenerate package-lock\.json with npm install and commit the updated lockfile/,
    );
    assert.equal(readFileSync(eventsFile, "utf8"), "");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup rejects a malformed package.json before installation", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-malformed-package-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory],
      { cwd: projectRoot, encoding: "utf8" },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
      readFileSync(manifestCheckScript),
    );
    writeFileSync(join(checkoutDirectory, "package.json"), '{"name":');
    writeFileSync(
      join(checkoutDirectory, "package-lock.json"),
      JSON.stringify({
        name: "release-test",
        version: "1.0.0",
        lockfileVersion: 3,
        packages: {
          "": {
            name: "release-test",
            version: "1.0.0",
          },
        },
      }),
    );
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exec "$REAL_NODE" "$@"
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  printf 'dependency-install\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 1
fi
printf 'unexpected npm command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      POST_MERGE_EVENTS_FILE: eventsFile,
      REAL_NODE: process.execPath,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };
    const result = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /package\.json is missing or invalid/,
    );
    assert.match(
      result.stderr,
      /regenerate package-lock\.json with npm install and commit the updated lockfile/,
    );
    assert.equal(readFileSync(eventsFile, "utf8"), "");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup rejects valid but unusable package.json roots before validation or installation", () => {
  for (const [description, packageManifest] of [
    ["null", null],
    ["array", []],
  ]) {
    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), `post-merge-unusable-package-root-${description}-test-`),
    );
    const checkoutDirectory = join(temporaryDirectory, "checkout");
    const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
    const fakeBinDirectory = join(temporaryDirectory, "bin");
    const eventsFile = join(temporaryDirectory, "events.txt");
    const fakeNodePath = join(fakeBinDirectory, "node");
    const fakeNpmPath = join(fakeBinDirectory, "npm");

    try {
      const mkdirResult = spawnSync(
        "mkdir",
        ["-p", checkoutScriptsDirectory, fakeBinDirectory],
        { cwd: projectRoot, encoding: "utf8" },
      );
      assert.equal(mkdirResult.status, 0);
      writeFileSync(
        join(checkoutScriptsDirectory, "post-merge.sh"),
        readFileSync(postMergeScript),
        { mode: 0o755 },
      );
      writeFileSync(
        join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
        readFileSync(manifestCheckScript),
      );
      writeFileSync(
        join(checkoutDirectory, "package.json"),
        JSON.stringify(packageManifest),
      );
      writeFileSync(
        join(checkoutDirectory, "package-lock.json"),
        JSON.stringify({
          name: "release-test",
          version: "1.0.0",
          lockfileVersion: 3,
          packages: {
            "": {
              name: "release-test",
              version: "1.0.0",
            },
          },
        }),
      );
      writeFileSync(eventsFile, "");

      writeFileSync(
        fakeNodePath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exec "$REAL_NODE" "$@"
fi
if [ "$1" = "scripts/validate-release-env.mjs" ]; then
  printf 'release-validation-env\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );
      writeFileSync(
        fakeNpmPath,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ]; then
  printf 'dependency-install\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected npm command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
        { mode: 0o755 },
      );

      const env = {
        ...process.env,
        POST_MERGE_EVENTS_FILE: eventsFile,
        REAL_NODE: process.execPath,
        PATH: `${fakeBinDirectory}:${process.env.PATH}`,
      };
      const result = spawnSync(
        "bash",
        [join(checkoutScriptsDirectory, "post-merge.sh")],
        {
          cwd: temporaryDirectory,
          encoding: "utf8",
          env,
        },
      );

      assert.equal(result.status, 1);
      assert.match(
        result.stderr,
        /package\.json is valid JSON but has an unusable root value; expected an object/,
      );
      assert.match(
        result.stderr,
        /regenerate package-lock\.json with npm install and commit the updated lockfile/,
      );
      assert.equal(readFileSync(eventsFile, "utf8"), "");
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
});

test("post-merge setup resolves the checkout when invoked outside its root", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-outside-checkout-test-"),
  );
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync("mkdir", ["-p", fakeBinDirectory], {
      cwd: projectRoot,
      encoding: "utf8",
    });
    assert.equal(mkdirResult.status, 0);
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  printf 'manifest-check-pwd=%s args=%s\n' "$PWD" "$*" >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
if [ "$1" = "scripts/validate-release-env.mjs" ]; then
  printf 'validator-pwd=%s args=%s\n' "$PWD" "$*" >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  printf 'ci-pwd=%s args=%s\n' "$PWD" "$*" >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
if [ "$1" = "run" ] && [ "$2" = "validate:release" ]; then
  printf 'validate-pwd=%s args=%s\n' "$PWD" "$*" >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected npm command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      INTEGRATION_TEST_DATABASE_URL: dedicatedDatabaseUrl,
      POST_MERGE_EVENTS_FILE: eventsFile,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };

    const result = spawnSync("bash", [postMergeScript], {
      cwd: temporaryDirectory,
      encoding: "utf8",
      env,
    });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(
      readFileSync(eventsFile, "utf8"),
      [
        `manifest-check-pwd=${projectRoot} args=scripts/check-release-manifests.mjs`,
        `validator-pwd=${projectRoot} args=scripts/validate-release-env.mjs`,
        `ci-pwd=${projectRoot} args=ci --no-audit --no-fund`,
        `validate-pwd=${projectRoot} args=run validate:release`,
        "",
      ].join("\n"),
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup stops before validation or installation when manifests are out of sync", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-manifest-mismatch-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory],
      { cwd: projectRoot, encoding: "utf8" },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
      readFileSync(manifestCheckScript),
    );
    writeFileSync(join(checkoutDirectory, "package.json"), "{}");
    writeFileSync(join(checkoutDirectory, "package-lock.json"), "{}");
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  printf 'post-merge: package.json and package-lock.json are out of sync\n' >&2
  printf 'post-merge: regenerate package-lock.json with npm install and commit the updated lockfile\n' >&2
  exit 1
fi
printf 'unexpected node command: %s\\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
printf 'unexpected npm command: %s\\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      POST_MERGE_EVENTS_FILE: eventsFile,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };
    const result = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /package\.json and package-lock\.json are out of sync/,
    );
    assert.match(
      result.stderr,
      /regenerate package-lock\.json with npm install and commit the updated lockfile/,
    );
    assert.equal(readFileSync(eventsFile, "utf8"), "");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup stops before installation when peer metadata drifts", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-peer-metadata-drift-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory],
      { cwd: projectRoot, encoding: "utf8" },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
      readFileSync(manifestCheckScript),
    );
    writeFileSync(
      join(checkoutDirectory, "package.json"),
      JSON.stringify({
        name: "release-test",
        version: "1.0.0",
        peerDependenciesMeta: {
          "optional-peer": {
            optional: true,
          },
        },
      }),
    );
    writeFileSync(
      join(checkoutDirectory, "package-lock.json"),
      JSON.stringify({
        name: "release-test",
        version: "1.0.0",
        lockfileVersion: 3,
        packages: {
          "": {
            name: "release-test",
            version: "1.0.0",
            peerDependenciesMeta: {
              "optional-peer": {
                optional: false,
              },
            },
          },
        },
      }),
    );
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exec "$REAL_NODE" "$@"
fi
if [ "$1" = "scripts/validate-release-env.mjs" ]; then
  printf 'release-validation-env\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 1
fi
printf 'unexpected node command: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
printf 'dependency-install: %s\n' "$*" >> "$POST_MERGE_EVENTS_FILE"
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      POST_MERGE_EVENTS_FILE: eventsFile,
      REAL_NODE: process.execPath,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };
    const result = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(result.status, 1);
    assert.match(
      result.stderr,
      /peerDependenciesMeta.*optional-peer/,
    );
    assert.match(
      result.stderr,
      /regenerate package-lock\.json with npm install and commit the updated lockfile/,
    );
    assert.equal(readFileSync(eventsFile, "utf8"), "");
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup preserves npm diagnostics and stops before release validation when dependency installation fails", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-install-failure-test-"),
  );
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync("mkdir", ["-p", fakeBinDirectory], {
      cwd: projectRoot,
      encoding: "utf8",
    });
    assert.equal(mkdirResult.status, 0);

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ]; then
  exit 0
fi
if [ "$1" = "scripts/validate-release-env.mjs" ]; then
  printf 'validator\\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected node command: %s\\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  printf 'dependency-install\\n' >> "$POST_MERGE_EVENTS_FILE"
   printf 'npm error code EUSAGE\\n' >&2
   printf 'npm error npm ci can only install packages when package.json and package-lock.json are in sync\\n' >&2
  exit 1
fi
if [ "$1" = "run" ] && [ "$2" = "validate:release" ]; then
  printf 'release-validation\\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected npm command: %s\\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      INTEGRATION_TEST_DATABASE_URL: dedicatedDatabaseUrl,
      POST_MERGE_EVENTS_FILE: eventsFile,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };

    const result = spawnSync("bash", [postMergeScript], {
      cwd: projectRoot,
      encoding: "utf8",
      env,
    });

    assert.equal(result.status, 1);
    assert.match(result.stderr, /npm error code EUSAGE/);
    assert.match(
      result.stderr,
      /npm error npm ci can only install packages when package\.json and package-lock\.json are in sync/,
    );
    assert.equal(
      readFileSync(eventsFile, "utf8"),
      ["validator", "dependency-install", ""].join("\n"),
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup recovers from an interrupted dependency installation", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-install-recovery-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const installStateFile = join(temporaryDirectory, "install-state");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory],
      { cwd: projectRoot, encoding: "utf8" },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutDirectory, "package.json"),
      JSON.stringify({
        name: "release-recovery-test",
        version: "1.0.0",
      }),
    );
    writeFileSync(
      join(checkoutDirectory, "package-lock.json"),
      JSON.stringify({
        name: "release-recovery-test",
        version: "1.0.0",
        lockfileVersion: 3,
        packages: {
          "": {
            name: "release-recovery-test",
            version: "1.0.0",
          },
        },
      }),
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
      readFileSync(manifestCheckScript),
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "validate-release-env.mjs"),
      readFileSync(guardScript),
    );
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ] || [ "$1" = "scripts/validate-release-env.mjs" ]; then
  exec "$REAL_NODE" "$@"
fi
printf 'unexpected node command: %s\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  if [ ! -f "$RELEASE_INSTALL_STATE_FILE" ]; then
    mkdir -p node_modules
    printf 'partial dependency tree\n' > node_modules/partial.txt
    : > "$RELEASE_INSTALL_STATE_FILE"
    printf 'dependency-install-interrupted\n' >> "$POST_MERGE_EVENTS_FILE"
    printf 'npm error code EINTR\n' >&2
    printf 'npm error process interrupted during dependency installation\n' >&2
    exit 130
  fi
  rm -rf node_modules
  mkdir -p node_modules
  printf 'reconciled dependency tree\n' > node_modules/reconciled.txt
  printf 'dependency-install-recovered\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
if [ "$1" = "run" ] && [ "$2" = "validate:release" ]; then
  if [ ! -f node_modules/reconciled.txt ]; then
    printf 'release validation ran before dependencies were reconciled\n' >&2
    exit 1
  fi
  printf 'release-validation\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected npm command: %s\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      INTEGRATION_TEST_DATABASE_URL: dedicatedDatabaseUrl,
      POST_MERGE_EVENTS_FILE: eventsFile,
      REAL_NODE: process.execPath,
      RELEASE_INSTALL_STATE_FILE: installStateFile,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };

    const firstAttempt = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(firstAttempt.status, 130);
    assert.match(firstAttempt.stderr, /npm error code EINTR/);
    assert.match(
      firstAttempt.stderr,
      /npm error process interrupted during dependency installation/,
    );
    assert.equal(readFileSync(eventsFile, "utf8"), "dependency-install-interrupted\n");
    assert.equal(
      readFileSync(join(checkoutDirectory, "node_modules", "partial.txt"), "utf8"),
      "partial dependency tree\n",
    );

    const secondAttempt = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(secondAttempt.status, 0, secondAttempt.stderr);
    assert.equal(
      readFileSync(eventsFile, "utf8"),
      [
        "dependency-install-interrupted",
        "dependency-install-recovered",
        "release-validation",
        "",
      ].join("\n"),
    );
    assert.equal(
      readFileSync(
        join(checkoutDirectory, "node_modules", "reconciled.txt"),
        "utf8",
      ),
      "reconciled dependency tree\n",
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup bypasses an incomplete npm cache before release validation", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-cache-recovery-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const sharedCacheDirectory = join(temporaryDirectory, "shared-cache");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory, sharedCacheDirectory],
      { cwd: projectRoot, encoding: "utf8" },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutDirectory, "package.json"),
      JSON.stringify({
        name: "release-cache-recovery-test",
        version: "1.0.0",
      }),
    );
    writeFileSync(
      join(checkoutDirectory, "package-lock.json"),
      JSON.stringify({
        name: "release-cache-recovery-test",
        version: "1.0.0",
        lockfileVersion: 3,
        packages: {
          "": {
            name: "release-cache-recovery-test",
            version: "1.0.0",
          },
        },
      }),
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
      readFileSync(manifestCheckScript),
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "validate-release-env.mjs"),
      readFileSync(guardScript),
    );
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ] || [ "$1" = "scripts/validate-release-env.mjs" ]; then
  exec "$REAL_NODE" "$@"
fi
printf 'unexpected node command: %s\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  if [ "$4" != "--cache" ]; then
    printf 'incomplete cache entry\n' > "$NPM_CONFIG_CACHE/incomplete-entry"
    printf 'dependency-install-cache-failed\n' >> "$POST_MERGE_EVENTS_FILE"
    printf 'npm error code EINTEGRITY\n' >&2
    printf 'npm error cached package data appears to be corrupted\n' >&2
    exit 1
  fi
  if [ "$5" = "$NPM_CONFIG_CACHE" ] || [ ! -f "$NPM_CONFIG_CACHE/incomplete-entry" ]; then
    printf 'isolated cache retry did not bypass the damaged shared cache\n' >&2
    exit 1
  fi
  mkdir -p node_modules
  printf 'reconciled with isolated cache\n' > node_modules/reconciled.txt
  printf 'dependency-install-cache-recovered\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
if [ "$1" = "run" ] && [ "$2" = "validate:release" ]; then
  if [ ! -f node_modules/reconciled.txt ]; then
    printf 'release validation ran before cache recovery completed\n' >&2
    exit 1
  fi
  printf 'release-validation\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 0
fi
printf 'unexpected npm command: %s\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      INTEGRATION_TEST_DATABASE_URL: dedicatedDatabaseUrl,
      NPM_CONFIG_CACHE: sharedCacheDirectory,
      POST_MERGE_EVENTS_FILE: eventsFile,
      REAL_NODE: process.execPath,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };
    const result = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /npm error code EINTEGRITY/);
    assert.match(
      result.stderr,
      /npm error cached package data appears to be corrupted/,
    );
    assert.match(
      result.stderr,
      /retrying once with an isolated npm cache/,
    );
    assert.equal(
      readFileSync(eventsFile, "utf8"),
      [
        "dependency-install-cache-failed",
        "dependency-install-cache-recovered",
        "release-validation",
        "",
      ].join("\n"),
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test("post-merge setup preserves npm diagnostics when dependency recovery fails", () => {
  const temporaryDirectory = mkdtempSync(
    join(tmpdir(), "post-merge-install-recovery-failure-test-"),
  );
  const checkoutDirectory = join(temporaryDirectory, "checkout");
  const checkoutScriptsDirectory = join(checkoutDirectory, "scripts");
  const fakeBinDirectory = join(temporaryDirectory, "bin");
  const eventsFile = join(temporaryDirectory, "events.txt");
  const installStateFile = join(temporaryDirectory, "install-state");
  const fakeNodePath = join(fakeBinDirectory, "node");
  const fakeNpmPath = join(fakeBinDirectory, "npm");

  try {
    const mkdirResult = spawnSync(
      "mkdir",
      ["-p", checkoutScriptsDirectory, fakeBinDirectory],
      { cwd: projectRoot, encoding: "utf8" },
    );
    assert.equal(mkdirResult.status, 0);
    writeFileSync(
      join(checkoutDirectory, "package.json"),
      JSON.stringify({
        name: "release-recovery-failure-test",
        version: "1.0.0",
      }),
    );
    writeFileSync(
      join(checkoutDirectory, "package-lock.json"),
      JSON.stringify({
        name: "release-recovery-failure-test",
        version: "1.0.0",
        lockfileVersion: 3,
        packages: {
          "": {
            name: "release-recovery-failure-test",
            version: "1.0.0",
          },
        },
      }),
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "post-merge.sh"),
      readFileSync(postMergeScript),
      { mode: 0o755 },
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "check-release-manifests.mjs"),
      readFileSync(manifestCheckScript),
    );
    writeFileSync(
      join(checkoutScriptsDirectory, "validate-release-env.mjs"),
      readFileSync(guardScript),
    );
    writeFileSync(eventsFile, "");

    writeFileSync(
      fakeNodePath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf 'v20.20.0\n'
  exit 0
fi
if [ "$1" = "--check" ]; then
  exit 0
fi
if [ "$1" = "scripts/check-release-manifests.mjs" ] || [ "$1" = "scripts/validate-release-env.mjs" ]; then
  exec "$REAL_NODE" "$@"
fi
printf 'unexpected node command: %s\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );
    writeFileSync(
      fakeNpmPath,
      `#!/bin/sh
if [ "$1" = "--version" ]; then
  printf '10.8.2\n'
  exit 0
fi
if [ "$1" = "ci" ] && [ "$2" = "--no-audit" ] && [ "$3" = "--no-fund" ]; then
  if [ ! -f "$RELEASE_INSTALL_STATE_FILE" ]; then
    mkdir -p node_modules
    printf 'partial dependency tree\n' > node_modules/partial.txt
    : > "$RELEASE_INSTALL_STATE_FILE"
    printf 'dependency-install-interrupted\n' >> "$POST_MERGE_EVENTS_FILE"
    printf 'npm error code EINTR\n' >&2
    printf 'npm error process interrupted during dependency installation\n' >&2
    exit 130
  fi
  printf 'dependency-install-retry-failed\n' >> "$POST_MERGE_EVENTS_FILE"
  printf 'npm error code EUSAGE\n' >&2
  printf 'npm error npm ci could not reconcile the partial dependency tree\n' >&2
  exit 1
fi
if [ "$1" = "run" ] && [ "$2" = "validate:release" ]; then
  printf 'release-validation\n' >> "$POST_MERGE_EVENTS_FILE"
  exit 1
fi
printf 'unexpected npm command: %s\n' "$*" >&2
exit 1
`,
      { mode: 0o755 },
    );

    const env = {
      ...process.env,
      INTEGRATION_TEST_DATABASE_URL: dedicatedDatabaseUrl,
      POST_MERGE_EVENTS_FILE: eventsFile,
      REAL_NODE: process.execPath,
      RELEASE_INSTALL_STATE_FILE: installStateFile,
      PATH: `${fakeBinDirectory}:${process.env.PATH}`,
    };

    const firstAttempt = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(firstAttempt.status, 130);
    assert.match(firstAttempt.stderr, /npm error code EINTR/);
    assert.match(
      firstAttempt.stderr,
      /npm error process interrupted during dependency installation/,
    );
    assert.equal(
      readFileSync(join(checkoutDirectory, "node_modules", "partial.txt"), "utf8"),
      "partial dependency tree\n",
    );

    const secondAttempt = spawnSync(
      "bash",
      [join(checkoutScriptsDirectory, "post-merge.sh")],
      {
        cwd: temporaryDirectory,
        encoding: "utf8",
        env,
      },
    );

    assert.equal(secondAttempt.status, 1);
    assert.match(secondAttempt.stderr, /npm error code EUSAGE/);
    assert.match(
      secondAttempt.stderr,
      /npm error npm ci could not reconcile the partial dependency tree/,
    );
    assert.equal(
      readFileSync(eventsFile, "utf8"),
      [
        "dependency-install-interrupted",
        "dependency-install-retry-failed",
        "",
      ].join("\n"),
    );
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
