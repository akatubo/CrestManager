import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const manifestFields = [
  "name",
  "version",
  "license",
  "engines",
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
  "peerDependenciesMeta",
  "bundleDependencies",
];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function changedKeys(packageValue, lockfileValue) {
  if (!isObject(packageValue) || !isObject(lockfileValue)) {
    return [];
  }

  return [
    ...new Set([...Object.keys(packageValue), ...Object.keys(lockfileValue)]),
  ].filter(
    (key) =>
      !isDeepStrictEqual(
        packageValue[key] ?? null,
        lockfileValue[key] ?? null,
      ),
  );
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    console.error(
      `post-merge: package.json and package-lock.json are out of sync; ${path} is missing or invalid`,
    );
    console.error(
      "post-merge: regenerate package-lock.json with npm install and commit the updated lockfile",
    );
    process.exit(1);
  }
}

const packageManifest = readJson("package.json");
const lockfile = readJson("package-lock.json");
const lockfileRoot = lockfile.packages?.[""];

if (!lockfileRoot || typeof lockfileRoot !== "object") {
  console.error(
    "post-merge: package.json and package-lock.json are out of sync; package-lock.json has no root package entry",
  );
  console.error(
    "post-merge: regenerate package-lock.json with npm install and commit the updated lockfile",
  );
  process.exit(1);
}

const mismatches = manifestFields.filter(
  (field) =>
    !isDeepStrictEqual(
      packageManifest[field] ?? null,
      lockfileRoot[field] ?? null,
    ),
);

if (mismatches.length > 0) {
  const detailedMismatches = mismatches.flatMap((field) => {
    const keys = changedKeys(
      packageManifest[field] ?? null,
      lockfileRoot[field] ?? null,
    );
    return keys.length > 0 ? keys.map((key) => `${field}.${key}`) : [];
  });
  const mismatchDetails =
    detailedMismatches.length > 0
      ? `; changed keys: ${detailedMismatches.join(", ")}`
      : "";

  console.error(
    `post-merge: package.json and package-lock.json are out of sync (${mismatches.join(", ")} differ${mismatchDetails})`,
  );
  console.error(
    "post-merge: regenerate package-lock.json with npm install and commit the updated lockfile",
  );
  process.exit(1);
}