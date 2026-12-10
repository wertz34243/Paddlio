import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { getSupabaseConfigMessage, isSupabaseConfigured, supabaseAnonKey, supabaseUrl } from "./supabaseConfig";

import { adoptionPath, devOnlyFetch } from "./devAdoptionGuard";

export const supabase: SupabaseClient<Database> | null = isSupabaseConfigured
  ? createClient<Database>(supabaseUrl as string, supabaseAnonKey as string, {
      ...(typeof window !== "undefined" && window.location.pathname.startsWith(adoptionPath) ? { global: { fetch: devOnlyFetch } } : {}),
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

export const getSupabaseClient = (): SupabaseClient<Database> | null => {
  if (!isSupabaseConfigured) {
    console.info(`Paddlio Cloud ist deaktiviert: ${getSupabaseConfigMessage()} Die App nutzt weiter LocalStorage.`);
    return null;
  }

  return supabase;
};
