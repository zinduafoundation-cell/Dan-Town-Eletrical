#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const { Client } = pg;

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    if (!process.env[key]) process.env[key] = line.slice(separator + 1).trim();
  }
}

loadEnvFile(path.resolve(".env.local"));
loadEnvFile(path.resolve("apps/web/.env.local"));

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl || databaseUrl.includes("YOUR_PASSWORD") || databaseUrl.includes("YOUR_PROJECT")) {
  console.error("Supabase repair is blocked: set DATABASE_URL in .env.local or apps/web/.env.local.");
  process.exit(1);
}

const migrationPath = path.resolve("supabase/migrations/20261219000000_supabase_customer_catalog_repair.sql");
const sql = fs.readFileSync(migrationPath, "utf8");
const client = new Client({ connectionString: databaseUrl, ssl: databaseUrl.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined });

try {
  await client.connect();
  await client.query("begin");
  await client.query(sql);
  await client.query("commit");
  console.log("Supabase customer/catalog repair applied successfully.");
} catch (error) {
  await client.query("rollback").catch(() => {});
  console.error("Supabase repair failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
