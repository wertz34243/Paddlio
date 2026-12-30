import { describe, expect, it } from "vitest";
import { applyReadingPreferences, DEFAULT_READING_PREFERENCES, normalizeReadingPreferences, persistReadingPreferences, readReadingPreferences, READING_PREFERENCES_KEY } from "./readingPreferences";
describe("reading preferences", () => {
  it("defaults disabled for missing or malformed data", () => {
    expect(normalizeReadingPreferences(null)).toEqual(DEFAULT_READING_PREFERENCES);
    expect(normalizeReadingPreferences([])).toEqual(DEFAULT_READING_PREFERENCES);
    expect(normalizeReadingPreferences({ size: "unsupported", highContrast: "true" })).toEqual(DEFAULT_READING_PREFERENCES);
    expect(readReadingPreferences({ getItem: () => "{broken", setItem: () => undefined })).toEqual(DEFAULT_READING_PREFERENCES);
  });
  it("migrates active legacy settings but leaves normal inactive", () => {
    expect(normalizeReadingPreferences({ size: "extra", highContrast: false })).toEqual({ enabled:true,size:"extra",highContrast:false });
    expect(normalizeReadingPreferences({ size: "normal", highContrast: true })).toEqual({ enabled:true,size:"normal",highContrast:true });
    expect(normalizeReadingPreferences({size:"normal",highContrast:false})).toEqual(DEFAULT_READING_PREFERENCES);
  });
  it("persists explicit disable with previous selections intact", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key:string)=>values.get(key)??null,setItem:(key:string,value:string)=>{values.set(key,value)} };
    const original={enabled:true,size:"extra",highContrast:true} as const;
    expect(persistReadingPreferences(original,storage)).toBe(true);
    expect(readReadingPreferences(storage)).toEqual(original);
    const off={...original,enabled:false};
    expect(persistReadingPreferences(off,storage)).toBe(true);
    expect(values.get(READING_PREFERENCES_KEY)).toBe('{"enabled":false,"size":"extra","highContrast":true}');
    expect(readReadingPreferences(storage)).toEqual(off);
    expect(persistReadingPreferences({...readReadingPreferences(storage),enabled:true},storage)).toBe(true);
    expect(readReadingPreferences(storage)).toEqual(original);
  });
  it("keeps working if storage access is denied", () => {
    const unavailable={getItem:()=>{throw new Error("blocked")},setItem:()=>{throw new Error("quota")}};
    expect(readReadingPreferences(unavailable)).toEqual(DEFAULT_READING_PREFERENCES);
    expect(persistReadingPreferences({enabled:true,size:"large",highContrast:true},unavailable)).toBe(false);
  });
  it("applies or disables size and contrast independently without changing theme", () => {
    const root={dataset:{poTheme:"light"}};
    const active={enabled:true,size:"large",highContrast:true} as const;
    applyReadingPreferences(active,root);
    expect(root.dataset).toEqual({poTheme:"light",paddlioReadingSize:"large",paddlioReadingContrast:"high"});
    applyReadingPreferences({...active,enabled:false},root);
    expect(root.dataset).toEqual({poTheme:"light",paddlioReadingSize:"normal",paddlioReadingContrast:"normal"});
    applyReadingPreferences(active,root);
    expect(root.dataset).toEqual({poTheme:"light",paddlioReadingSize:"large",paddlioReadingContrast:"high"});
  });
});