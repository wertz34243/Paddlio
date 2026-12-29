import { isDevelopmentDeployment } from "./appEnvironment";

const normalizeEnvValue = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().replace(/^["']|["']$/g, "").trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const DEV_ID = "nlllqsfdhfiwticrcrnp";
const PROD_ID = "twlkhfbrrwjwppxinmpn";
export const SUPABASE_PROJECT_ID = isDevelopmentDeployment ? DEV_ID : PROD_ID;
export const SUPABASE_PROJECT_URL = `https://${SUPABASE_PROJECT_ID}.supabase.co`;

// Fail closed when the configured URL disagrees with the deployment.
// The DEV hostname remains a DEV safety signal even if the build mode is missing.
export function resolveSupabaseProjectUrl(value: unknown, development: boolean, hostname = ""): string {
  const raw = normalizeEnvValue(value);
  if (development && hostname === "app.paddlio.de") return "";
  const expected = `https://${development ? DEV_ID : PROD_ID}.supabase.co`;
  if (!raw) return development ? "" : expected;
  try {
    const url = new URL(raw);
    return url.origin === expected && url.pathname === "/" &&
      !url.username && !url.password && !url.search && !url.hash ? expected : "";
  } catch {
    return "";
  }
}

const rawSupabaseUrl = normalizeEnvValue(import.meta.env.VITE_SUPABASE_URL);
const rawSupabaseAnonKey = normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);
const hostname = typeof window !== "undefined" ? window.location.hostname : "";

export const supabaseUrl = resolveSupabaseProjectUrl(rawSupabaseUrl, isDevelopmentDeployment, hostname);
export const supabaseAnonKey = rawSupabaseAnonKey;

export const supabaseConfigIssues = [
  !supabaseUrl ? "VITE_SUPABASE_URL fehlt oder passt nicht zur Umgebung" : undefined,
  !rawSupabaseAnonKey ? "VITE_SUPABASE_ANON_KEY fehlt" : undefined,
].filter((issue): issue is string => Boolean(issue));

export const isSupabaseConfigured = supabaseConfigIssues.length === 0;
export const getSupabaseConfigMessage = (): string => {
  if (isSupabaseConfigured) return "Supabase ist konfiguriert.";
  return `Supabase ist noch nicht vollständig konfiguriert: ${supabaseConfigIssues.join(", ")}. Bitte die Einstellungen der Umgebung prüfen.`;
};
