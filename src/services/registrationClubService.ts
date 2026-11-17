import { getSupabaseClient } from "../lib/supabase";

export type RegistrationClub = { clubId: string; name: string; status: "active" };

/** Public registration contract: never fall back to the private clubs table/cache. */
export async function listRegistrationClubs(): Promise<RegistrationClub[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Vereinsliste ist nicht verfügbar.");
  const { data, error } = await client.rpc("list_registration_clubs" as never);
  if (error) throw error;
  const rows = data as unknown;
  if (!Array.isArray(rows) || rows.some((row) => !row || typeof row.id !== "string" || typeof row.name !== "string")) {
    throw new Error("Ungültige Vereinsliste.");
  }
  return rows.map((row) => ({ clubId: row.id, name: row.name, status: "active" as const }))
    .sort((a, b) => a.name.localeCompare(b.name, "de-DE"));
}
