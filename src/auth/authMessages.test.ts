import { describe, expect, it } from "vitest";
import { isUserVisibleLoginMessage, PROFILE_SYNC_RETRY_MESSAGE, registrationClosedMessage, REGISTRATION_CLOSED_MESSAGE } from "./authMessages";

describe("auth login messages", () => {
  it("keeps email confirmation visible on the login screen", () => {
    expect(isUserVisibleLoginMessage("E-Mail-Adresse bestätigt. Du kannst dich jetzt anmelden.")).toBe(true);
    expect(isUserVisibleLoginMessage("Bestätigungslink geöffnet. Bitte melde dich an; erst die erfolgreiche Anmeldung bestätigt den Zugang.")).toBe(true);
  });

  it("keeps the neutral login prompt visible", () => {
    expect(isUserVisibleLoginMessage("Bitte melde dich mit deinem Paddlio Cloud-Konto an.")).toBe(true);
  });

  it("hides technical profile sync fallback warnings from the login screen", () => {
    expect(
      isUserVisibleLoginMessage(
        "Cloud eingeschränkt: Profil konnte nicht bestätigt werden. Die Rolle ist lokal abgeleitet und wird beim nächsten erfolgreichen Profil-Sync überschrieben.",
      ),
    ).toBe(false);
  });

  it("hides internal provider and RLS details from the login screen", () => {
    expect(isUserVisibleLoginMessage("Supabase: new row violates row-level security policy for table profiles")).toBe(false);
    expect(isUserVisibleLoginMessage(PROFILE_SYNC_RETRY_MESSAGE)).toBe(false);
  });
});

describe("closed registration message", () => {
  it("explains the gate without asking the user to retry or change valid inputs", () => {
    expect(registrationClosedMessage({code:"signup_disabled"})).toBe(REGISTRATION_CLOSED_MESSAGE);
    expect(REGISTRATION_CLOSED_MESSAGE).toContain("kein Vereinsantrag");
    expect(REGISTRATION_CLOSED_MESSAGE).not.toContain("Passwort");
  });
  it("does not mistake unrelated signup errors for a closed registration", () => {
    for (const code of ["over_email_send_rate_limit","unexpected_failure","user_already_exists","captcha_failed","422","SIGNUP_DISABLED",""]) {
      expect(registrationClosedMessage({code})).toBeNull();
    }
    expect(registrationClosedMessage(null)).toBeNull();
  });
});
