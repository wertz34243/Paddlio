/** Never reflect provider error descriptions or tokens into UI/logs. */
export function registrationConfirmationError(search: string, hash: string): string {
  const params = [new URLSearchParams(search), new URLSearchParams(hash.replace(/^#/, ""))];
  return params.some((p) => p.has("error") || p.has("error_code"))
    ? "Die E-Mail-Bestätigung konnte nicht abgeschlossen werden. Der Vereinsbeitritt ist nicht bestätigt. Bitte fordere bei Bedarf eine neue Bestätigungsmail an oder kontaktiere die Vereinsverwaltung."
    : "";
}
