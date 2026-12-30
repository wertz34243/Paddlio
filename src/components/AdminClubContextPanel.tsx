import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { listCloudClubs, type CloudClub } from "../services/clubService";
import { canSelectAdminClubContext, selectOwnAdminClubContext } from "../services/adminClubContextService";

export function AdminClubContextPanel() {
  const { currentUser, profile, cloudStatus, pendingSyncCount, failedSyncCount, refreshCloudData } = useAuth();
  const actorId = currentUser?.id;
  const allowed = canSelectAdminClubContext(actorId, profile);
  const currentClubId = (profile as typeof profile & { active_club_id?: string | null })?.active_club_id ?? profile?.club_id ?? "";
  const [clubs, setClubs] = useState<CloudClub[]>([]);
  const [selection, setSelection] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setClubs([]); setSearch(""); setError(""); setConfirmation("");
    if (!allowed) return;
    setLoading(true);
    listCloudClubs().then((rows) => { if (!cancelled) setClubs(rows.filter((row) => row.status === "active")); })
      .catch(() => { if (!cancelled) setError("Vereine konnten nicht geladen werden. Bitte aktualisieren."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [actorId, allowed]);
  useEffect(() => { setSelection(currentClubId); }, [actorId, currentClubId]);
  if (!allowed || !actorId) return null;
  const blocked = cloudStatus !== "connected" || pendingSyncCount > 0 || failedSyncCount > 0;
  const chosen = clubs.find((row) => row.id === selection);
  const current = clubs.find((row) => row.id === currentClubId);
  const visible = clubs.filter((club) => club.id === selection || (club.name + " " + club.city).toLocaleLowerCase("de").includes(search.toLocaleLowerCase("de").trim()));
  async function changeContext() {
    if (!actorId || !chosen || blocked || busy || selection === currentClubId) return;
    setBusy(true); setError(""); setConfirmation("");
    try {
      await selectOwnAdminClubContext(actorId, chosen.id);
      setConfirmation("Vereinskontext gespeichert. Mitgliedschaften und Rollen bleiben unverändert.");
      try { await refreshCloudData(); }
      catch { setError("Kontext gespeichert; Ansicht bitte neu laden."); }
    } catch (e) { setError(e instanceof Error ? e.message : "Vereinskontext konnte nicht bestätigt werden."); }
    finally { setBusy(false); }
  }
  return <section className="section-block stack" aria-label="Admin-Vereinskontext">
    <h3>Admin-Vereinskontext</h3>
    <p className="card-note">Aktiver Verein: {current?.name ?? (currentClubId ? "Wird geladen" : "Keiner")}. Dieser Wechsel ändert keine Mitgliedschaften und verleiht keine Vereinsrollen.</p>
    <label>Verein suchen
      <input type="search" value={search} disabled={busy || loading || blocked} onChange={(e) => setSearch(e.target.value)} placeholder="Name oder Ort" />
    </label>
    <label>Aktiven Verein auswählen
      <select value={selection} disabled={busy || loading || blocked} onChange={(e) => { setSelection(e.target.value); setConfirmation(""); }}>
        <option value="">Verein auswählen</option>
        {visible.map((row) => <option key={row.id} value={row.id}>{row.name}{row.city ? " · " + row.city : ""}</option>)}
      </select>
    </label>
    <button type="button" className="secondary-button" disabled={busy || loading || blocked || !chosen || selection === currentClubId} onClick={() => void changeContext()}>
      {busy ? "Wird gespeichert …" : "Vereinskontext wechseln"}
    </button>
    {blocked && <p className="card-note">Nur bei bestätigter Cloud-Verbindung und abgeschlossener Synchronisierung verfügbar.</p>}
    {error && <p className="error-text" role="alert">{error}</p>}
    {confirmation && <p className="card-note" role="status">{confirmation}</p>}
  </section>;
}