# Coach-Zuordnung beim Import erhalten

Stand: 22.11.2026. Basis: develop / 32acb6f.

Beim lokalen Speichern und Laden ersetzte bindDataToUser die vorhandene
createdByUserId einer Trainingszeile durch den angemeldeten Nutzer. Der spätere
Snapshot-Abgleich übertrug diese ID als coach_id. Die Korrektur erhält die bereits
normalisierte Ersteller-/Coach-Referenz; bestehende Besitzer- und Athletenzuordnungen
bleiben getrennt. Neue Importzeilen behalten ihren eigenen Ersteller.

Änderung: src/data/storage.ts, eine fachliche Zuweisung und ein Kommentar.
Regression: src/data/storage.trainingIdentity.test.ts, 16 Fälle mit CSV/XLSX,
Trainingsplan-/Wettkampfimport, wiederholtem Import, unterschiedlichen Nutzern und
Speichern/Laden bis zum erzeugten Cloud-Payload. Externe Persistenz ist ersetzt.

Isolierter Git-Kandidat: TypeScript erfolgreich; 240 Tests in 41 Dateien bestanden;
Build erfolgreich (bestehende Vite-Warnung für einen Chunk über 500 kB).
Der frühere Arbeitsbaum-Lauf mit 464 Tests enthielt zusätzlich eine ältere lokale Kandidatenkopie.
Gegenprobe mit alter Produktzeile: 11 der 16 Regressionstests fehlgeschlagen.

DEV-Bereitstellung am 22.11.2026 ausdrücklich freigegeben: ausschließlich develop,
bestehendes geschütztes Preview-Ziel dev.paddlio.de und Supabase DEV.
Keine Migration, keine Änderung bestehender Konten, keine Production-Änderung.
Unabhängige lokale Website-/Screenshot-Änderungen gehören nicht zu diesem Commit.

Deployment-SHA, Schutzprüfung, Browser-Nachtest und Fixture-Cleanup werden nach
Bereitstellung in HANDOFF.md und docs/deployment/release-review-2026-11-06.md
lokal fortgeschrieben. Bis zu deren Abschluss keine neue Gerätefreigabe.
