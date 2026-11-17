import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

// Each screenshot test owns exactly one synthetic training, including its cleanup.
export async function createDevCalendarFixture(): Promise<() => Promise<void>> {
  const url = process.env.VITE_SUPABASE_URL;
  const email = process.env.PADDLIO_E2E_COACH_EMAIL;
  if (url !== "https://nlllqsfdhfiwticrcrnp.supabase.co" || email !== "e2e-coach@paddlio.de") {
    throw new Error("Calendar fixtures require the dedicated DEV coach.");
  }
  const client = createClient(url, process.env.VITE_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const login = await client.auth.signInWithPassword({ email, password: process.env.PADDLIO_E2E_COACH_PASSWORD! });
  if (login.error || !login.data.user) throw new Error("DEV fixture login failed.");
  const id = randomUUID();
  const now = new Date();
  const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const inserted = await client.from("training_plan_items").insert({
    id, owner_id: login.data.user.id, coach_id: login.data.user.id,
    title: `E2E Calendar ${id}`, date, start_time: "12:00", duration_minutes: 45,
    area: "Wassertraining", training_type: "K1 Technik", boat_class: "K1",
    goal: "Synthetic calendar fixture", intensity: "mittel", status: "planned",
  });
  if (inserted.error) {
    await client.auth.signOut({ scope: "local" });
    throw new Error(`DEV fixture insert failed: ${inserted.error.code}`);
  }
  return async () => {
    try {
      const deleted = await client.from("training_plan_items").delete().eq("id", id);
      const remaining = await client.from("training_plan_items").select("id", { count: "exact", head: true }).eq("id", id);
      if (deleted.error || remaining.error || remaining.count !== 0) throw new Error(`DEV fixture cleanup failed: ${id}`);
    } finally {
      await client.auth.signOut({ scope: "local" });
    }
  };
}
