import { expect, it } from "vitest";
import { registrationConfirmationError } from "./registrationConfirmation";
it("shows failed confirmation without exposing provider details or secrets", () => {
  const message = registrationConfirmationError("?error=server_error&error_description=private", "#access_token=secret");
  expect(message).toContain("nicht abgeschlossen");
  expect(message).not.toMatch(/private|secret/);
  expect(registrationConfirmationError("", "#error_code=unexpected_failure")).toContain("nicht bestätigt");
  expect(registrationConfirmationError("", "")).toBe("");
});
