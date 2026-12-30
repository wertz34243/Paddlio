import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import ReadingPreferences from "../components/ReadingPreferences";
import { getInitials } from "../domain/profile";
import type { AppLanguage, MeasurementUnit, User, UserProfile } from "../domain/types";
import type { ProfileSyncDiagnostics } from "../auth/AuthProvider";
import { discardOfflineQueueItem, getOfflineQueueDiagnostics, getTrainingConflicts, resolveTrainingConflict } from "../services/offlineQueueService";
import { validateProfileImage } from "../domain/profileImage";
import { ACCOUNT_DELETION_CONFIRMATION, deleteOwnAccount, downloadPersonalDataExport } from "../services/accountPrivacyService";
import type { CloudWriteResult } from "../services/cloudWriteService";

type SettingsViewProps = {
  user: User;
  syncStatus?: {
    status: string;
    syncCount: number;
    pendingSyncCount: number;
    failedSyncCount: number;
    lastSyncAt: string;
    message: string;
    showDiagnostics: boolean;
    buildCommit: string;
    profileSyncDiagnostics: ProfileSyncDiagnostics;
    onRetrySync?: () => Promise<void>;
  };
  onSave: (settings: Pick<UserProfile, "profileImageDataUrl" | "darkMode" | "measurementUnit" | "language">) => Promise<CloudWriteResult>;
  onLogout: (accountDeleted?: boolean) => Promise<void>;
};

const measurementUnits: Array<{ value: MeasurementUnit; label: string }> = [
  { value: "metrisch", label: "Metrisch" },
  { value: "imperial", label: "Imperial" },
];

const languages: Array<{ value: AppLanguage; label: string }> = [
  { value: "de", label: "Deutsch" },
  { value: "en", label: "English" },
];

export function SettingsView({ user, syncStatus, onSave, onLogout }: SettingsViewProps) {
  const [draft, setDraft] = useState(() => ({
    profileImageDataUrl: user.profile.profileImageDataUrl,
    darkMode: user.profile.darkMode,
    measurementUnit: user.profile.measurementUnit,
    language: user.profile.language,
  }));
  const [isDirty, setIsDirty] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [imageError, setImageError] = useState("");
  const [privacyAction, setPrivacyAction] = useState<"" | "export" | "delete">("");
  const [privacyMessage, setPrivacyMessage] = useState("");
  const [logoutMessage, setLogoutMessage] = useState("");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirmation, setDeleteConfirmation] = useState("");

  useEffect(() => {
    if (isDirty || isSaving) return;
    setDraft({
      profileImageDataUrl: user.profile.profileImageDataUrl,
      darkMode: user.profile.darkMode,
      measurementUnit: user.profile.measurementUnit,
      language: user.profile.language,
    });
  }, [user.userId, user.updatedAt, isDirty, isSaving]);

  const updateDraft = <K extends keyof typeof draft>(key: K, value: (typeof draft)[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setIsDirty(true);
    setSavedMessage("");
  };

  const handleImageChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    const validationError = validateProfileImage(file);
    if (validationError) {
      setImageError(validationError);
      event.target.value = "";
      return;
    }
    setImageError("");

    const reader = new FileReader();
    reader.addEventListener("load", () => {
      updateDraft("profileImageDataUrl", typeof reader.result === "string" ? reader.result : "");
    });
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsSaving(true);
    setSavedMessage("");
    setSettingsError("");
    try {
      const result = await onSave(draft);
      setSavedMessage(result === "synced" ? "Einstellungen gespeichert und synchronisiert" : "Einstellungen lokal gespeichert. Die Synchronisierung folgt automatisch.");
      setIsDirty(false);
      window.setTimeout(() => setSavedMessage(""), 2600);
    } catch (error) {
      console.error("Profileinstellungen konnten nicht gespeichert werden", error);
      setSettingsError("Die Einstellungen konnten nicht gespeichert werden. Deine Auswahl bleibt erhalten.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleExport = async () => {
    setPrivacyAction("export");
    setPrivacyMessage("");
    try {
      await downloadPersonalDataExport();
      setPrivacyMessage("Dein persönlicher Datenexport wurde erstellt.");
    } catch (error) {
      setPrivacyMessage(error instanceof Error ? error.message : "Der Export ist fehlgeschlagen.");
    } finally {
      setPrivacyAction("");
    }
  };

  const handleDelete = async () => {
    setPrivacyAction("delete");
    setPrivacyMessage("");
    try {
      await deleteOwnAccount(deleteConfirmation, user.userId);
      await onLogout(true);
    } catch (error) {
      setPrivacyMessage(error instanceof Error ? error.message : "Die Kontolöschung ist fehlgeschlagen.");
      setPrivacyAction("");
    }
  };

  return (
    <form className="profile-form stack segment-panel" onSubmit={handleSubmit}>
      <section className="profile-hero-card">
        <div className="profile-avatar large">
          {draft.profileImageDataUrl ? <img src={draft.profileImageDataUrl} alt="" /> : getInitials(user.profile)}
        </div>
        <div>
          <h2>App und Profilbild</h2>
          <span>{user.profile.club || "Kein Verein"}</span>
        </div>
      </section>

      {syncStatus ? <SettingsSyncPanel syncStatus={syncStatus} /> : null}

      <section className="section-block">
        <div className="section-heading">
          <div>
            <p className="eyebrow">App</p>
            <h3>Einstellungen</h3>
          </div>
        </div>
        <label>
          Profilbild
          <input accept="image/jpeg,image/png,image/webp" type="file" onChange={handleImageChange} />
          {imageError ? <small className="error-text" role="alert">{imageError}</small> : null}
        </label>
        <div className="form-grid">
          <label>
            Maßeinheiten
            <select name="measurementUnit" value={draft.measurementUnit} onChange={(event) => updateDraft("measurementUnit", event.target.value as MeasurementUnit)}>
              {measurementUnits.map((unit) => (
                <option key={unit.value} value={unit.value}>
                  {unit.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Sprache
            <select name="language" value={draft.language} onChange={(event) => updateDraft("language", event.target.value as AppLanguage)}>
              {languages.map((language) => (
                <option key={language.value} value={language.value}>
                  {language.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="toggle-row">
          <span>Dark Mode</span>
          <input name="darkMode" type="checkbox" checked={draft.darkMode} onChange={(event) => updateDraft("darkMode", event.target.checked)} />
        </label>
      </section>

      <div className="sticky-save">
        <button className="save-button" type="submit" disabled={isSaving}>
          {isSaving ? "Einstellungen werden gespeichert…" : "Einstellungen speichern"}
        </button>
        {settingsError ? <span className="error-text" role="alert">{settingsError}</span> : null}
        {savedMessage ? <span>{savedMessage}</span> : null}
      </div>

      <ReadingPreferences />

      <section className="section-block" aria-labelledby="privacy-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Datenschutz & Rechtliches</p>
            <h3 id="privacy-heading">Deine Daten bei Paddlio</h3>
          </div>
        </div>
        <p className="card-note">Paddlio verarbeitet Konto-, Profil-, Vereins-, Trainings-, Wettkampf-, Kommunikations- und Gerätedaten, soweit du die jeweiligen Funktionen nutzt.</p>
        <details>
          <summary>Datenschutzhinweise</summary>
          <div className="legal-copy">
            <p>Kontodaten dienen Anmeldung und Berechtigungsprüfung. Trainings-, Feedback-, Team- und Wettkampfdaten werden für Planung, Durchführung und Auswertung verarbeitet. Lokaler Gerätespeicher ermöglicht Offline-Nutzung und Synchronisation.</p>
            <p>Es ist kein Marketing-Tracking im Client eingebaut. Externe Dienste werden nur für ausdrücklich genutzte Funktionen wie Supabase-Cloudspeicherung oder eine verbundene Polar-Integration angesprochen.</p>
            <p>Eigene Profildaten kannst du im Profil berichtigen. Über den Auskunftsexport erhältst du eine maschinenlesbare Kopie der Daten deines Kontos. Aufbewahrung und Kontaktwege sind in der öffentlichen Datenschutzerklärung beschrieben. Datenschutzanfragen: <a href="mailto:datenschutz@paddlio.de">datenschutz@paddlio.de</a>.</p>
          </div>
        </details>
        <details>
          <summary>Impressum</summary>
          <p className="card-note">Tobias Kuhn<br />Opladener Str. 131<br />42699 Solingen<br />Deutschland<br /><a href="mailto:info@paddlio.de">info@paddlio.de</a></p>
        </details>
        <p>Technische Hilfe und Accountprobleme: <a href="mailto:support@paddlio.de">support@paddlio.de</a></p>
        <div className="privacy-actions">
          <button className="secondary-button" type="button" disabled={privacyAction !== ""} onClick={() => void handleExport()}>
            {privacyAction === "export" ? "Export wird erstellt..." : "Eigene Daten exportieren"}
          </button>
          <p className="card-note">Der JSON-Export wird serverseitig auf dein angemeldetes Konto begrenzt.</p>
        </div>
      </section>

      <section className="section-block account-deletion" aria-labelledby="delete-account-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Gefahrenbereich</p>
            <h3 id="delete-account-heading">Konto und Daten löschen</h3>
          </div>
        </div>
        <p className="card-note">Die Löschung entfernt dein Paddlio-Konto und die zugehörigen persönlichen Daten dauerhaft. Gemeinsame Vereinsinhalte werden entsprechend ihrer fachlichen Zuordnung behandelt.</p>
        {!deleteOpen ? (
          <button className="danger-button" type="button" onClick={() => setDeleteOpen(true)}>Kontolöschung vorbereiten</button>
        ) : (
          <div className="account-deletion-confirmation">
            <label htmlFor="account-delete-confirmation">
              Gib zur Bestätigung <strong>{ACCOUNT_DELETION_CONFIRMATION}</strong> ein.
            </label>
            <input
              id="account-delete-confirmation"
              autoComplete="off"
              value={deleteConfirmation}
              onChange={(event) => setDeleteConfirmation(event.target.value)}
            />
            <div className="inline-actions">
              <button className="secondary-button" type="button" disabled={privacyAction === "delete"} onClick={() => { setDeleteOpen(false); setDeleteConfirmation(""); }}>Abbrechen</button>
              <button className="danger-button" type="button" disabled={privacyAction === "delete" || deleteConfirmation !== ACCOUNT_DELETION_CONFIRMATION} onClick={() => void handleDelete()}>
                {privacyAction === "delete" ? "Konto wird gelöscht..." : "Konto endgültig löschen"}
              </button>
            </div>
          </div>
        )}
        {privacyMessage ? <p className="settings-sync-detail" role="status">{privacyMessage}</p> : null}
      </section>

      <section className="section-block account-actions">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Account</p>
            <h3>Sitzung</h3>
          </div>
        </div>
        <p className="card-note">Melde dich ab, wenn du Paddlio auf einem geteilten Gerät nutzt.</p>
        <button className="danger-button" type="button" onClick={() => { setLogoutMessage(""); void onLogout().catch((error) => setLogoutMessage(error instanceof Error ? error.message : "Logout fehlgeschlagen.")); }}>
          Logout
        </button>
        {logoutMessage ? <p className="settings-sync-detail" role="alert">{logoutMessage}</p> : null}
      </section>
    </form>
  );
}

function SettingsSyncPanel({ syncStatus }: { syncStatus: NonNullable<SettingsViewProps["syncStatus"]> }) {
  const [diagnosticRevision, setDiagnosticRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setDiagnosticRevision(value => value + 1);
    window.addEventListener("paddlio-sync-queue-changed", refresh);
    return () => window.removeEventListener("paddlio-sync-queue-changed", refresh);
  }, []);
  const conflicts = getTrainingConflicts();
  const [conflictMessage, setConflictMessage] = useState("");
  const decideConflict = async (id: string, choice: "server" | "local") => {
    if (!window.confirm(choice === "server" ? "Lokalen Entwurf verwerfen und Serverstand behalten?" : "Den angezeigten Serverstand bewusst durch deinen Entwurf ersetzen?")) return;
    try { await resolveTrainingConflict(id, choice); setConflictMessage("Entscheidung gespeichert."); }
    catch { setConflictMessage("Der Serverstand hat sich geändert oder ist nicht erreichbar. Dein Entwurf bleibt erhalten. Bitte erneut vergleichen."); }
    setDiagnosticRevision(value => value + 1);
  };
  const diagnostics = syncStatus.showDiagnostics ? getOfflineQueueDiagnostics(true) : [];
  const [retrying, setRetrying] = useState(false);
  const retrySync = async () => {
    if (!syncStatus.onRetrySync || retrying) return;
    setRetrying(true);
    try { await syncStatus.onRetrySync(); }
    finally { setRetrying(false); setDiagnosticRevision(value => value + 1); }
  };
  void diagnosticRevision;
  const formatMatch = (value: boolean | null | undefined) => value === true ? "true" : value === false ? "false" : "null";
  const discardLegacyItem = (queueItemId: string) => {
    if (!window.confirm("Lokalen Legacy-Eintrag verwerfen? Dadurch wird nur dieser lokale Queue-Eintrag entfernt. Training und Cloud-Feedback bleiben unverändert.")) return;
    if (discardOfflineQueueItem(queueItemId)) setDiagnosticRevision((value) => value + 1);
  };
  const syncLabel = syncStatus.lastSyncAt
    ? new Date(syncStatus.lastSyncAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })
    : "";
  const label =
    syncStatus.status === "connected" ? "Vollständig synchronisiert" :
      syncStatus.status === "syncing" ? "Sync läuft..." :
          syncStatus.status === "pending" ? "Synchronisierung ausstehend" :
          syncStatus.status === "limited" ? "Teilweise synchronisiert" :
            syncStatus.status === "offline" ? "Offline" :
              syncStatus.status === "error" ? "Nicht synchronisiert" :
                "Lokal";
  const message =
    syncStatus.status === "connected" ? (syncLabel ? `Letzter Sync um ${syncLabel}.` : "Deine Daten sind synchronisiert.") :
      syncStatus.status === "syncing" ? "Änderungen werden gerade abgeglichen." :
        syncStatus.status === "pending" ? "Änderungen warten auf Synchronisation." :
          syncStatus.status === "limited" ? "Die App ist nutzbar, einige Zusatzbereiche konnten nicht synchronisiert werden." :
            syncStatus.status === "error" ? "Profil, Training oder Kernspeicher konnten nicht sicher synchronisiert werden." :
              syncStatus.status === "offline" ? "Du bist offline. Änderungen werden später synchronisiert." :
                "Lokaler Modus aktiv.";
  const tone = syncStatus.status === "connected" ? "green" : syncStatus.status === "error" ? "red" : "yellow";

  return (
    <section className={`section-block settings-sync-panel ${tone}`}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">Synchronisierung</p>
          <h3>Cloud Status</h3>
        </div>
        <span className="settings-sync-pill">{label}</span>
      </div>
      <p className="card-note">{message}</p>
      <div className="settings-sync-facts">
        <span>{syncStatus.syncCount} Datensätze bestätigt</span>
        <span>{syncStatus.pendingSyncCount} ausstehend</span>
        <span>{syncStatus.failedSyncCount} fehlgeschlagen</span>
        {syncLabel ? <span>Letzter Sync {syncLabel}</span> : null}
      </div>
      {syncStatus.onRetrySync && (syncStatus.pendingSyncCount > 0 || syncStatus.failedSyncCount > 0) ? (
        <button className="secondary-button" type="button" disabled={retrying || syncStatus.status === "syncing" || syncStatus.status === "offline"} onClick={() => void retrySync()}>Jetzt synchronisieren</button>
      ) : null}
      {syncStatus.showDiagnostics ? <p className="card-note">DEV Build: {syncStatus.buildCommit}</p> : null}
      {syncStatus.message && syncStatus.status !== "connected" ? (
        <p className="settings-sync-detail">{syncStatus.message}</p>
      ) : null}
      {conflicts.length > 0 ? <section aria-label="Trainingskonflikte">
        <h3>Training: Änderungen vergleichen</h3>
        <p>Dein Entwurf wurde nicht überschrieben. Entscheide, welcher Stand gespeichert bleiben soll.</p>
        {conflicts.map(item => <div key={item.id}>
          <strong>{String(item.payload.title ?? "Training")}</strong>
          <p>Dein Entwurf: {String(item.payload.duration_minutes ?? "–")} Minuten · Server: {String(item.conflictServer?.duration_minutes ?? "nicht verfügbar")} Minuten</p>
          <details><summary>Weitere Änderungen vergleichen</summary>
            <table><thead><tr><th>Angabe</th><th>Dein Entwurf</th><th>Server</th></tr></thead><tbody>
              {[["title", "Titel"], ["date", "Datum"], ["start_time", "Start"], ["goal", "Fokus"], ["notes", "Notizen"]].map(([key, label]) => <tr key={key}><td>{label}</td><td>{String(item.payload[key] ?? "–")}</td><td>{String(item.conflictServer?.[key] ?? "–")}</td></tr>)}
            </tbody></table>
          </details>
          <button type="button" onClick={() => void decideConflict(item.id, "server")}>Serverstand behalten</button>
          <button type="button" disabled={!item.conflictServer?.updated_at} onClick={() => void decideConflict(item.id, "local")}>Meinen Entwurf übernehmen</button>
        </div>)}
        {conflictMessage ? <p role="status">{conflictMessage}</p> : null}
      </section> : null}
      {diagnostics.length > 0 ? (
        <details className="settings-sync-diagnostics">
          <summary>Technische Sync-Diagnose</summary>
          <ul>
            {diagnostics.map((item, index) => (
              <li key={`${item.table}-${item.entityId}-${index}`}>
                <code>{item.table}</code> · {item.operation} · {item.status === "pending" ? "ausstehend" : "fehlgeschlagen"} · Priorität {item.priority} · {item.entityId} · {item.errorCode} · {item.errorKind}
                <br />Scope {item.userScope} · {new Date(item.createdAt).toLocaleString("de-DE")}
                {item.table === "training_feedback" ? (
                  <>
                    <br />Typ {item.feedbackType} · Athlete aktuell: {formatMatch(item.athleteMatchesCurrentUser)}
                    <br />Autor aktuell: {formatMatch(item.authorMatchesCurrentUser)} · Coach aktuell: {formatMatch(item.coachMatchesCurrentUser)}
                    <br />Trainingszugriff: {String(item.hasTrainingAccess ?? "unknown")} · Legacy: {String(item.legacyPayload ?? false)}
                    <br />Entscheidung: <code>{item.repairDecision}</code>
                    {item.status === "failed" && (item.repairDecision === "cannot_reconstruct" || item.repairDecision === "invalid_foreign_identity") ? (
                      <button className="danger-button" type="button" onClick={() => discardLegacyItem(item.queueItemId)}>
                        Lokalen Legacy-Eintrag verwerfen
                      </button>
                    ) : null}
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {syncStatus.showDiagnostics ? (
        <details className="settings-sync-diagnostics">
          <summary>Profil-Sync-Diagnose</summary>
          <ul>
            <li>Eigenes Profil: {syncStatus.profileSyncDiagnostics.ownProfileFetch}</li>
            <li>Profilverzeichnis: {syncStatus.profileSyncDiagnostics.profileDirectoryFetch}</li>
            <li>Realtime: {syncStatus.profileSyncDiagnostics.realtime}</li>
            <li>Profilzeile vorhanden: {String(syncStatus.profileSyncDiagnostics.profileRowPresent)}</li>
            <li>Rolle geladen: {String(syncStatus.profileSyncDiagnostics.roleLoaded)}</li>
            <li>Verein geladen: {String(syncStatus.profileSyncDiagnostics.clubLoaded)}</li>
            <li>Aktiver Verein geladen: {String(syncStatus.profileSyncDiagnostics.activeClubLoaded)}</li>
            <li>Profilwarnung: {syncStatus.profileSyncDiagnostics.profileWarningReason || "keine"}</li>
            <li>Teilstatus: {syncStatus.profileSyncDiagnostics.partialSyncReason || "keiner"}</li>
            <li>Letzter Fehler: {syncStatus.profileSyncDiagnostics.lastErrorScope || "keiner"} · {syncStatus.profileSyncDiagnostics.lastErrorCode || "-"}</li>
            <li>HTTP-Status: {syncStatus.profileSyncDiagnostics.lastErrorStatus || "-"}</li>
            <li>Fehlerdetail: {syncStatus.profileSyncDiagnostics.lastErrorMessage || "-"}</li>
            <li>Letzter Profilerfolg: {syncStatus.profileSyncDiagnostics.lastSuccessAt ? new Date(syncStatus.profileSyncDiagnostics.lastSuccessAt).toLocaleString("de-DE") : "-"}</li>
          </ul>
        </details>
      ) : null}
    </section>
  );
}
