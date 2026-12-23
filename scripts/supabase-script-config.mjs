function readRequiredEnvironmentVariable(name, environment) {
  const value = environment[name]?.trim();

  if (!value) {
    throw new Error(`${name} must be set before running this script.`);
  }

  return value;
}

export function getSupabaseScriptConfig(environment = process.env) {
  const supabaseUrl = readRequiredEnvironmentVariable("NEXT_PUBLIC_SUPABASE_URL", environment);
  const serviceRoleKey = readRequiredEnvironmentVariable("SUPABASE_SERVICE_ROLE_KEY", environment);

  let parsedUrl;
  try {
    parsedUrl = new URL(supabaseUrl);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must be a valid URL.");
  }

  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL must use HTTP or HTTPS.");
  }

  return { supabaseUrl, serviceRoleKey };
}
