const env = process.env;
const preview = env.VERCEL_ENV === "preview";
const production = env.VERCEL_ENV === "production";
const target = production
  ? "https://twlkhfbrrwjwppxinmpn.supabase.co"
  : "https://nlllqsfdhfiwticrcrnp.supabase.co";
const mode = (env.VITE_APP_ENV || "").trim().toLowerCase();
const correctMode = production
  ? ["", "production"].includes(mode)
  : ["dev", "development", "preview", "test"].includes(mode);

if ((!preview && !production) || !correctMode || env.VITE_SUPABASE_URL !== target ||
    (production && env.VERCEL_GIT_COMMIT_REF !== "main")) {
  console.error("Paddlio build target mismatch.");
  process.exit(1);
}
