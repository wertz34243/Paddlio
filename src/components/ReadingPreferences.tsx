import { useEffect, useId, useLayoutEffect, useState } from "react";
import { applyReadingPreferences, persistReadingPreferences, readReadingPreferences, READING_PREFERENCES_KEY, type ReadingPreferences as Preferences, type ReadingSize } from "../lib/readingPreferences";
import "./ReadingPreferences.css";
export function ReadingPreferences({ variant = "settings" }: { variant?: "settings" | "menu" }) {
  const [preferences, setPreferences] = useState(readReadingPreferences);
  const [canPersist, setCanPersist] = useState(true);
  const id = useId();
  useLayoutEffect(() => applyReadingPreferences(preferences), [preferences]);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === READING_PREFERENCES_KEY || event.key === null) setPreferences(readReadingPreferences()); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  function update(patch: Partial<Preferences>) {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    setCanPersist(persistReadingPreferences(next));
  }
  const controls = <div className="reading-preferences-panel">
    <label className="reading-preferences-check" htmlFor={id + "-enabled"}>
      <input id={id + "-enabled"} type="checkbox" checked={preferences.enabled} onChange={(event) => update({ enabled: event.currentTarget.checked })} />
      Lesehilfe aktiv
    </label>
    {preferences.enabled && <>
      <label className="reading-preferences-field" htmlFor={id + "-size"}>
        Schriftgröße
        <select id={id + "-size"} value={preferences.size} onChange={(event) => update({ size: event.currentTarget.value as ReadingSize })}>
          <option value="normal">Normal</option><option value="large">Groß</option><option value="extra">Sehr groß</option>
        </select>
      </label>
      <label className="reading-preferences-check" htmlFor={id + "-contrast"}>
        <input id={id + "-contrast"} type="checkbox" checked={preferences.highContrast} onChange={(event) => update({ highContrast: event.currentTarget.checked })} />Hoher Kontrast
      </label>
    </>}
    <p className="reading-preferences-hint" role="status">{canPersist ? (preferences.enabled ? "Die Lesehilfe gilt auf allen Seiten und bleibt auf diesem Gerät gespeichert." : "Ausgeschaltet. Deine vorherigen Einstellungen bleiben für das nächste Einschalten gespeichert.") : "Die Einstellung gilt jetzt. Auf diesem Gerät kann sie nicht dauerhaft gespeichert werden."}</p>
  </div>;
  return variant === "menu" ? <details className="reading-preferences reading-preferences-menu"><summary className="reading-preferences-toggle">Einstellungen</summary>{controls}</details> : <section className="reading-preferences reading-preferences-settings" aria-label="Lesehilfe"><h3>Lesehilfe</h3>{controls}</section>;
}
export default ReadingPreferences;