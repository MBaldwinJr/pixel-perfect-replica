import { readFileSync } from "node:fs";

// The committed .env is deliberately public client configuration. Fail without
// exposing values if an unexpected variable or secret key is ever added.
const allowed = new Set(
  ["SUPABASE_PROJECT_ID", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_URL"].flatMap((key) => [
    key,
    `VITE_${key}`,
  ]),
);
const seen = new Set();
for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
  const normalized = line.trim();
  if (!normalized || normalized.startsWith("#")) continue;
  const match = /^([A-Z_]+)="([^"]+)"$/.exec(normalized);
  if (!match || !allowed.has(match[1]) || seen.has(match[1])) {
    throw new Error("Unexpected or duplicate variable in public .env.");
  }
  const [, key, value] = match;
  seen.add(key);
  if (
    (key.endsWith("_KEY") && !/^sb_publishable_[\w-]+$/.test(value)) ||
    (key.endsWith("_URL") && !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(value)) ||
    (key.endsWith("_PROJECT_ID") && !/^[a-z0-9]+$/.test(value))
  ) {
    throw new Error(`Invalid public value for ${key}.`);
  }
}
if (seen.size !== allowed.size) throw new Error("Public backend configuration is incomplete.");
console.log("Public environment configuration validated.");
