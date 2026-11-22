# Persistierte Importdaten ohne erneuten Cloud-Snapshot übernehmen

Basis: d6aacfe8. Freigabe für geschütztes DEV am 22.11.2026.

Nach gezielter Importpersistenz löste die allgemeine Zustandsübernahme einen
vollständigen Cloud-Abgleich einschließlich unverändertem Trainingsfeedback aus.
Der neue onImportPersisted/setPersistedData-Pfad speichert den lokalen Zustand
und dessen Revision, ohne einen Snapshot anzulegen oder bestehende Sync-Aufträge
zu verändern. Normale Bearbeitungen einschließlich Polar behalten ihren bisherigen
Synchronisierungsweg. Die Coach-ID-Korrektur bleibt unverändert.

Vier neue lokale Regressionen prüfen CSV/XLSX-Wettkampfimport, Wiederholung,
Cache-Reload, unveränderte Feedback-Payloads und Coach-/Athletenzuordnungen,
einen bereits geplanten echten Schreibauftrag sowie Offline-Aufträge und
gespeicherte Konfliktversionen. TypeScript, 244 Tests/42 Dateien und Build bestanden.
Vor Push wird zusätzlich der isolierte Kandidat geprüft.

Grenzen: Bereits wegen echter Änderungen geplante Vollabgleiche bleiben erhalten.
Allgemeiner Versionsschutz bei tatsächlichen Feedbackänderungen ist separat offen.
DEV-Browsernachtest und Gerätefreigabe werden in HANDOFF und Release-Bericht
dokumentiert. Keine Migration oder Änderung von Sicherheitsmechanismen.
