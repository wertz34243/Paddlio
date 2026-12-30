import { describe, expect, it } from "vitest";
import {
  applyReadingPreferences, DEFAULT_READING_PREFERENCES, normalizeReadingPreferences,
  persistReadingPreferences, readReadingPreferences, READING_PREFERENCES_KEY,
} from "./readingPreferences";

describe("reading preferences", () => {
  it("defaults safely for missing or malformed data", () => {
    expect(normalizeReadingPreferences(null)).toEqual(DEFAULT_READING_PREFERENCES);
    expect(normalizeReadingPreferences([])).toEqual(DEFAULT_READING_PREFERENCES);
    expect(normalizeReadingPreferences({ size: "unsupported", highContrast: "true" })).toEqual(DEFAULT_READING_PREFERENCES);
    expect(readReadingPreferences({ getItem: () => "{broken", setItem: () => undefined })).toEqual(DEFAULT_READING_PREFERENCES);
  });

  it("persists only validated local preferences and restores them", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(persistReadingPreferences({ size: "extra", highContrast: true }, storage)).toBe(true);
    expect(values.get(READING_PREFERENCES_KEY)).toBe('{"size":"extra","highContrast":true}');
    expect(readReadingPreferences(storage)).toEqual({ size: "extra", highContrast: true });
    expect(persistReadingPreferences({ size: "normal", highContrast: false }, storage)).toBe(true);
    expect(readReadingPreferences(storage)).toEqual(DEFAULT_READING_PREFERENCES);
  });

  it("keeps working if storage access is denied", () => {
    const unavailable = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("quota"); } };
    expect(readReadingPreferences(unavailable)).toEqual(DEFAULT_READING_PREFERENCES);
    expect(persistReadingPreferences({ size: "large", highContrast: true }, unavailable)).toBe(false);
  });

  it("applies size and contrast independently without changing application theme", () => {
    const root = { dataset: { poTheme: "light" } };
    applyReadingPreferences({ size: "large", highContrast: true }, root);
    expect(root.dataset).toEqual({ poTheme: "light", paddlioReadingSize: "large", paddlioReadingContrast: "high" });
    applyReadingPreferences({ size: "normal", highContrast: false }, root);
    expect(root.dataset).toEqual({ poTheme: "light", paddlioReadingSize: "normal", paddlioReadingContrast: "normal" });
  });
});

