import { useState } from "react";
import { getSupabaseClient } from "./lib/supabase";
import { supabaseUrl } from "./lib/supabaseConfig";
import { APP_ENVIRONMENT } from "./lib/appEnvironment";
import { allowedPreview, devOrigin, operatorMatches } from "./lib/devAdoptionGuard";

async function check() {
  const client = getSupabaseClient();
  if (!client || !["development", "preview"].includes(APP_ENVIRONMENT) || supabaseUrl !== devOrigin ||
    !allowedPreview(location.origin, location.pathname, __ADOPTION_HOST__, __ADOPTION_REVISION__)) {
    return { target: false, operator: false };
  }
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) return { target: false, operator: false };
  return { target: true, operator: await operatorMatches(data.user.id) };
}

export default function DevAdoption() {
  const [result, setResult] = useState({ target: false, operator: false });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<boolean | null>(null);
  async function run(write: boolean) {
    setBusy(true);
    setDone(null);
    try {
      const next = await check();
      setResult(next);
      if (write && next.target && next.operator) {
        const response = await getSupabaseClient()!.rpc("paddlio_dev_adopt_two_20261205");
        setDone(!response.error && response.data === 2);
      }
    } catch {
      setResult({ target: false, operator: false });
      if (write) setDone(false);
    } finally { setBusy(false); }
  }
  return <main><h1>DEV-Trainerzuordnungen</h1>
    <a href="/">Zum Paddlio-Dashboard</a>
    <p>DEV-Ziel bestätigt: {result.target ? "Ja" : "Nein"}</p>
    <p>Betreiberkonto bestätigt: {result.operator ? "Ja" : "Nein"}</p>
    <button disabled={busy} onClick={() => void run(false)}>Sitzung prüfen</button>
    <button disabled={busy || !result.target || !result.operator || done === true} onClick={() => void run(true)}>Beide Zuordnungen übernehmen</button>
    {done !== null && <p role="status">Übernahme bestätigt: {done ? "Ja" : "Nein"}</p>}
  </main>;
}
