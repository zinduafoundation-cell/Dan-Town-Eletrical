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
  console.error("Direct SQL migration blocked: set DATABASE_URL in .env.local or apps/web/.env.local.");
  process.exit(1);
}

const migrationsDir = path.resolve("supabase/migrations");
const files = fs.readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();
const client = new Client({ connectionString: databaseUrl, ssl: databaseUrl.includes("sslmode=require") ? { rejectUnauthorized: false } : undefined });

try {
  await client.connect();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8").trim();
    if (!sql) continue;
    console.log(`Applying: ${file}`);
    await client.query(sql);
  }
  console.log(`Applied ${files.length} migration files.`);
} catch (error) {
  console.error("Migration failed:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
