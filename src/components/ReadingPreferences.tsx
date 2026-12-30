import { useEffect, useId, useLayoutEffect, useState } from "react";
import {
  applyReadingPreferences,
  persistReadingPreferences,
  readReadingPreferences,
  READING_PREFERENCES_KEY,
  type ReadingPreferences as Preferences,
  type ReadingSize,
} from "../lib/readingPreferences";
import "./ReadingPreferences.css";

const sizeLabels: Record<ReadingSize, string> = { normal: "Normal", large: "Groß", extra: "Sehr groß" };

export function ReadingPreferences() {
  const [preferences, setPreferences] = useState(readReadingPreferences);
  const [canPersist, setCanPersist] = useState(true);
  const id = useId();

  useLayoutEffect(() => {
    applyReadingPreferences(preferences);
  }, [preferences]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === READING_PREFERENCES_KEY || event.key === null) {
        setPreferences(readReadingPreferences());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function update(patch: Partial<Preferences>) {
    const next = { ...preferences, ...patch };
    setPreferences(next);
    setCanPersist(persistReadingPreferences(next));
  }

  return (
    <details className="reading-preferences">
      <summary className="reading-preferences-toggle">
        <span aria-hidden="true" className="reading-preferences-icon">Aa</span>
        Lesehilfe
        <span className="reading-preferences-current">{sizeLabels[preferences.size]}{preferences.highContrast ? " · Kontrast" : ""}</span>
      </summary>
      <div className="reading-preferences-panel">
        <label className="reading-preferences-field" htmlFor={id + "-size"}>
          Schriftgröße
          <select id={id + "-size"} value={preferences.size} onChange={(event) => update({ size: event.currentTarget.value as ReadingSize })}>
            <option value="normal">Normal</option>
            <option value="large">Groß</option>
            <option value="extra">Sehr groß</option>
          </select>
        </label>
        <label className="reading-preferences-check" htmlFor={id + "-contrast"}>
          <input id={id + "-contrast"} type="checkbox" checked={preferences.highContrast} onChange={(event) => update({ highContrast: event.currentTarget.checked })} />
          Hoher Kontrast
        </label>
        <p className="reading-preferences-hint" role="status">{canPersist ? "Gilt auf allen Seiten dieser Website und bleibt auf diesem Gerät gespeichert." : "Die Einstellung gilt jetzt. Auf diesem Gerät kann sie nicht dauerhaft gespeichert werden."}</p>
      </div>
    </details>
  );
}

export default ReadingPreferences;

