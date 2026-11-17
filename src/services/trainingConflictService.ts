import { getSupabaseClient } from "../lib/supabase";

export class TrainingConflictError extends Error {
  readonly code = "TRAINING_CONFLICT";
  constructor(readonly server: Record<string, unknown> | null) {
    super("Das Training wurde zwischenzeitlich geändert. Dein lokaler Entwurf bleibt erhalten. Bitte in den Einstellungen entscheiden.");
  }
}

// The predicate and UPDATE execute together in PostgreSQL, under the existing RLS.
// A fresh browser timestamp must never be substituted for this read version.
export async function writeTrainingConditionally(payload: Record<string, unknown>, insertAllowed = true): Promise<Record<string, unknown>> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Cloud nicht verfügbar");
  const { _base_updated_at: base, ...values } = payload;
  delete values.updated_at;
  const table = () => (client.from("training_plan_items") as any);
  if (typeof base === "string" && base) {
    const { data, error } = await table().update(values).eq("id", values.id).eq("updated_at", base).select("*");
    if (error) throw error;
    if (data?.length === 1) return data[0];
  } else if (insertAllowed) {
    // Missing versions may create a NEW row, but can never overwrite an existing one.
    const { data, error } = await table().insert(values).select("*");
    if (!error && data?.length === 1) return data[0];
    if (error?.code !== "23505") throw error ?? new Error("Training nicht bestätigt");
  }
  const { data: current, error } = await table().select("*").eq("id", values.id).maybeSingle();
  if (error) throw error;
  // An exact replay is already saved; do not write or advance its version again.
  if (current && Object.entries(values).every(([key, value]) => JSON.stringify(current[key] ?? null) === JSON.stringify(value ?? null))) return current;
  throw new TrainingConflictError(current);
}
