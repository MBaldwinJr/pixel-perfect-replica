import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const fixture = mkdtempSync(join(root, ".drizzle-smoke-"));
const cli = join(root, "node_modules", "drizzle-kit", "bin.cjs");
const run = (...args) =>
  execFileSync(process.execPath, [cli, ...args], { cwd: root, stdio: "inherit" });

try {
  // Check existing migration metadata without connecting to a database.
  run("check", "--dialect", "postgresql", "--out", "./drizzle/migrations");

  // The repo's Drizzle schema is intentionally blank. Exercise the actual
  // TypeScript loader with a synthetic schema in a disposable local directory.
  const schema = join(fixture, "schema.ts");
  const out = join(fixture, "migrations");
  writeFileSync(
    schema,
    'import { pgTable, integer } from "drizzle-orm/pg-core";\n' +
      'export const probe = pgTable("p0_tooling_probe", { id: integer("id").primaryKey() });\n',
  );
  run("generate", "--dialect", "postgresql", "--schema", schema, "--out", out, "--name", "smoke");
  const sql = readdirSync(out).filter((name) => name.endsWith(".sql"));
  if (sql.length !== 1 || !readFileSync(join(out, sql[0]), "utf8").includes("p0_tooling_probe")) {
    throw new Error("Drizzle smoke check did not generate the expected synthetic SQL");
  }
  console.log("Drizzle migration tooling smoke check passed; no database was accessed.");
} finally {
  rmSync(fixture, { recursive: true, force: true });
}
