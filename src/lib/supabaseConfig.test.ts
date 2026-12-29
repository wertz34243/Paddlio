import { describe, expect, it } from "vitest";
import { resolveSupabaseProjectUrl } from "./supabaseConfig";
const dev = "https://nlllqsfdhfiwticrcrnp.supabase.co";
const prod = "https://twlkhfbrrwjwppxinmpn.supabase.co";
describe("strict release environment target", () => {
  it("allows explicit DEV and production URLs only for their own environment", () => {
    expect(resolveSupabaseProjectUrl(dev, true)).toBe(dev);
    expect(resolveSupabaseProjectUrl(prod, false)).toBe(prod);
    expect(resolveSupabaseProjectUrl(prod, true)).toBe("");
    expect(resolveSupabaseProjectUrl(dev, false)).toBe("");
  });
  it("keeps DEV fail-closed and preserves the existing production default", () => {
    expect(resolveSupabaseProjectUrl(undefined, true)).toBe("");
    expect(resolveSupabaseProjectUrl(undefined, false)).toBe(prod);
    expect(resolveSupabaseProjectUrl("https://other.supabase.co", false)).toBe("");
  });
  it("normalizes whitespace and rejects URL credentials, path, query and fragment", () => {
    expect(resolveSupabaseProjectUrl(` "${dev}/" `, true)).toBe(dev);
    for (const bad of [dev+"/rest/v1",dev+"?unsafe=1",dev+"#x",dev.replace("https://","https://user@"),dev.replace("https://","http://")]) {
      expect(resolveSupabaseProjectUrl(bad, true)).toBe("");
    }
  });
  it("never permits DEV data on the release hostname", () => {
    expect(resolveSupabaseProjectUrl(dev, true, "app.paddlio.de")).toBe("");
    expect(resolveSupabaseProjectUrl(prod, false, "app.paddlio.de")).toBe(prod);
  });
});
