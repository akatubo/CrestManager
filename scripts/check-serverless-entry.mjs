// Vercel compiles each server file separately and lets Node resolve the
// imports, so "./routes" or "@shared/schema" builds fine and then crashes at
// runtime. Do the same here: compile without bundling, then load the entry.
import { build } from "esbuild";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// Inside node_modules so that package imports resolve as they do when deployed.
const outdir = mkdtempSync(join(root, "node_modules", ".serverless-check-"));
try {
  const sources = ["api", "server", "shared"].flatMap((folder) =>
    readdirSync(join(root, folder)).filter((name) => name.endsWith(".ts")).map((name) => join(root, folder, name)),
  );
  await build({ entryPoints: sources, outdir, outbase: root, format: "esm", platform: "node", logLevel: "error" });
  writeFileSync(join(outdir, "package.json"), '{"type":"module"}');

  process.env.VERCEL = "1";
  process.env.SESSION_SECRET ??= "serverless-check-only";
  process.env.DATABASE_URL ??= "postgresql://unused:unused@localhost:1/unused";
  await import(pathToFileURL(join(outdir, "api", "index.js")).href);
  await import(pathToFileURL(join(outdir, "server", "index.js")).href);
  console.log("serverless entry loads");
} catch (error) {
  console.error("serverless entry failed to load:", error);
  process.exitCode = 1;
} finally {
  rmSync(outdir, { recursive: true, force: true });
}
process.exit();
