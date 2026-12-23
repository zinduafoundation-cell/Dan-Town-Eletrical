import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseScriptConfig } from "./scripts/supabase-script-config.mjs";

const { supabaseUrl, serviceRoleKey } = getSupabaseScriptConfig();

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  db: { schema: "public" },
});

async function applyMigrations() {
  const migrationsDir = "./supabase/migrations";
  const files = fs.readdirSync(migrationsDir).sort();

  for (const file of files) {
    if (!file.endsWith(".sql")) continue;

    const filePath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(filePath, "utf-8");

    console.log(`Applying migration: ${file}`);

    try {
      const { error } = await supabase.rpc("exec_sql", { sql_text: sql });
      if (error) {
        const response = await fetch(`${supabaseUrl}/rest/v1/`, {
          method: "POST",
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ query: sql }),
        });

        if (!response.ok) {
          console.warn(`Warning for ${file}:`, response.statusText);
        } else {
          console.log(`Applied: ${file}`);
        }
      } else {
        console.log(`Applied: ${file}`);
      }
    } catch (error) {
      console.error(`Error applying ${file}:`, error.message);
    }
  }
}

applyMigrations()
  .then(() => console.log("Migrations complete"))
  .catch((error) => console.error("Migration failed:", error));
