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
const maxDisplayedChangedKeys = 10;

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function changedKeys(packageValue, lockfileValue) {
  if (Array.isArray(packageValue) && Array.isArray(lockfileValue)) {
    const packageItems = new Set(packageValue);
    const lockfileItems = new Set(lockfileValue);

    return [
      ...new Set([...packageItems, ...lockfileItems]),
    ]
      .filter(
        (item) => packageItems.has(item) !== lockfileItems.has(item),
      )
      .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  }

  if (!isObject(packageValue) && !isObject(lockfileValue)) {
    return [];
  }

  const packageKeys = isObject(packageValue) ? Object.keys(packageValue) : [];
  const lockfileKeys = isObject(lockfileValue) ? Object.keys(lockfileValue) : [];

  return [
    ...new Set([...packageKeys, ...lockfileKeys]),
  ]
    .filter(
      (key) =>
        !isDeepStrictEqual(
          packageValue?.[key] ?? null,
          lockfileValue?.[key] ?? null,
        ),
    )
    .sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}

function formatChangedKeys(keys) {
  if (keys.length === 0) {
    return "";
  }

  const displayedKeys = keys.slice(0, maxDisplayedChangedKeys);
  const omittedCount = keys.length - displayedKeys.length;
  const omittedKeys =
    omittedCount > 0 ? `, ... (+${omittedCount} more)` : "";

  return `; changed keys: ${displayedKeys.join(", ")}${omittedKeys}`;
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
if (!isObject(packageManifest)) {
  console.error(
    "post-merge: package.json is valid JSON but has an unusable root value; expected an object",
  );
  console.error(
    "post-merge: regenerate package-lock.json with npm install and commit the updated lockfile",
  );
  process.exit(1);
}

const lockfile = readJson("package-lock.json");
const lockfileVersion = lockfile?.lockfileVersion ?? "unknown";
const lockfilePackages = lockfile?.packages;

// npm lockfile v2 and v3 both describe the project package at packages[""].
// Keep this check based on that stable shape rather than an exact version so a
// future npm lockfile can continue to work when it preserves the same root
// descriptor location.
if (!isObject(lockfilePackages)) {
  console.error(
    `post-merge: package.json and package-lock.json are out of sync; package-lock.json has no usable packages map for lockfileVersion ${lockfileVersion}`,
  );
  console.error(
    'post-merge: expected an object containing the root package entry at packages[""]; regenerate package-lock.json with npm install and commit the updated lockfile',
  );
  process.exit(1);
}

if (!Object.hasOwn(lockfilePackages, "")) {
  console.error(
    `post-merge: package.json and package-lock.json are out of sync; package-lock.json has no root package entry for lockfileVersion ${lockfileVersion}`,
  );
  console.error(
    'post-merge: expected the root package entry at packages[""]; regenerate package-lock.json with npm install and commit the updated lockfile',
  );
  process.exit(1);
}

const lockfileRoot = lockfilePackages[""];
if (!isObject(lockfileRoot)) {
  console.error(
    `post-merge: package.json and package-lock.json are out of sync; package-lock.json has a malformed root package entry for lockfileVersion ${lockfileVersion}`,
  );
  console.error(
    'post-merge: expected packages[""] to be an object; regenerate package-lock.json with npm install and commit the updated lockfile',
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
  console.error(
    `post-merge: package.json and package-lock.json are out of sync (${mismatches.join(", ")} differ${formatChangedKeys(detailedMismatches)})`,
  );
  console.error(
    "post-merge: regenerate package-lock.json with npm install and commit the updated lockfile",
  );
  process.exit(1);
}