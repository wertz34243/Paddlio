export type ReadingSize = "normal" | "large" | "extra";
export type ReadingPreferences = { enabled: boolean; size: ReadingSize; highContrast: boolean };
export const READING_PREFERENCES_KEY = "paddlio.reading-preferences.v1";
export const DEFAULT_READING_PREFERENCES: Readonly<ReadingPreferences> = { enabled: false, size: "normal", highContrast: false };
type ReadingStorage = Pick<Storage, "getItem" | "setItem">;
export function normalizeReadingPreferences(value: unknown): ReadingPreferences {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { ...DEFAULT_READING_PREFERENCES };
  const input = value as Record<string, unknown>;
  const size: ReadingSize = input.size === "large" || input.size === "extra" ? input.size : "normal";
  const highContrast = input.highContrast === true;
  const enabled = typeof input.enabled === "boolean" ? input.enabled : size !== "normal" || highContrast;
  return { enabled, size, highContrast };
}
function getLocalStorage(): ReadingStorage | undefined {
  try { return typeof window === "undefined" ? undefined : window.localStorage; } catch { return undefined; }
}
export function readReadingPreferences(storage = getLocalStorage()): ReadingPreferences {
  try { const raw = storage?.getItem(READING_PREFERENCES_KEY); return raw ? normalizeReadingPreferences(JSON.parse(raw)) : { ...DEFAULT_READING_PREFERENCES }; }
  catch { return { ...DEFAULT_READING_PREFERENCES }; }
}
export function persistReadingPreferences(preferences: ReadingPreferences, storage = getLocalStorage()): boolean {
  try { if (!storage) return false; storage.setItem(READING_PREFERENCES_KEY, JSON.stringify(normalizeReadingPreferences(preferences))); return true; }
  catch { return false; }
}
type ReadingRoot = Pick<HTMLElement, "dataset">;
export function applyReadingPreferences(preferences: ReadingPreferences, root: ReadingRoot | undefined = typeof document === "undefined" ? undefined : document.documentElement): void {
  if (!root) return;
  const normalized = normalizeReadingPreferences(preferences);
  root.dataset.paddlioReadingSize = normalized.enabled ? normalized.size : "normal";
  root.dataset.paddlioReadingContrast = normalized.enabled && normalized.highContrast ? "high" : "normal";
}
export function initializeReadingPreferences(): ReadingPreferences {
  const preferences = readReadingPreferences(); applyReadingPreferences(preferences); return preferences;
}