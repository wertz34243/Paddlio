import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "@e965/xlsx";
import { loadData, saveData } from "./storage";
import { fromCloudTraining, toCloudTraining } from "../services/trainingService";
import { syncDataSnapshotToCloud } from "../services/migrationService";
import { persistImportedEntities } from "../services/importPersistenceService";
import { parseImportFile } from "../features/importExport/parser";
import { analyzeWorkbook, executeImport } from "../features/importExport/engine";
import type { CloudProfile } from "../services/profileService";

const { writeTraining } = vi.hoisted(() => ({
  writeTraining: vi.fn(async (payload: Record<string, unknown>) => ({ ...payload, updated_at: "2026-11-22T10:00:00Z" })),
}));
// Only the transport boundary is replaced; parsing, storage, snapshot sync and
// training-to-cloud mapping remain real. No request can reach DEV.
vi.mock("../lib/supabase", () => ({ getSupabaseClient: () => ({}) }));
vi.mock("../services/trainingConflictService", async (original) => ({
  ...await original<typeof import("../services/trainingConflictService")>(),
  writeTrainingConditionally: writeTraining,
}));
vi.mock("../services/competitionService", () => ({ upsertCloudCompetition: vi.fn() }));
vi.mock("../services/resultsReadinessService", () => ({ calculatePersonalBests: () => [] }));
vi.mock("../services/localFirstCacheService", () => ({ writeLocalFirstCache: vi.fn().mockResolvedValue(undefined), isLocalFirstCacheBlocked: vi.fn().mockReturnValue(false), getLocalFirstCacheGeneration: vi.fn().mockReturnValue("test-generation"), mayReadLegacyLocalFirstCache: vi.fn().mockReturnValue(true) }));

const coach = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const athlete = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const observer = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const trainingId = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const club = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const cloudRow = {
  id: trainingId, owner_id: coach, coach_id: coach, assigned_athlete_id: athlete,
  club_id: club, title: "Existing coached training", date: "2026-11-23", start_time: "10:00",
  duration_minutes: 60, area: "Wassertraining", training_type: "K1 Technik", boat_class: "K1",
  status: "planned", updated_at: "2026-11-21T10:00:00Z",
};
const identity = { id: trainingId, owner_id: coach, coach_id: coach, assigned_athlete_id: athlete, club_id: club };

beforeEach(() => {
  vi.clearAllMocks();
  const store = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  } });
  // Override the module-level fallback cache as well as browser storage between cases.
  for (const actor of [athlete, coach, observer]) window.localStorage.setItem(`paddlio_data_${actor}`, "null");
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", vi.fn(() => { throw new Error("Unexpected network request in local import regression"); }));
});
afterEach(() => vi.unstubAllGlobals());

describe("training identities across local storage and imports", () => {
  it.each([athlete, coach, observer])("preserves a distinct coach and assigned athlete when cached by %s", (actor) => {
    const data = loadData(actor);
    data.plan = [fromCloudTraining(cloudRow, actor)];
    for (let round = 0; round < 3; round++) {
      saveData(actor, data);
      data.plan = loadData(actor).plan;
      expect(toCloudTraining(data.plan[0])).toMatchObject(identity);
      expect(data.plan[0].createdByUserId).toBe(coach);
    }
  });

  it("preserves an explicitly empty creator instead of assigning the current user", () => {
    const data = loadData(athlete);
    data.plan = [{ ...fromCloudTraining(cloudRow, athlete), createdByUserId: "" }];
    saveData(athlete, data);
    expect(toCloudTraining(loadData(athlete).plan[0]).coach_id).toBeNull();
  });

  for (const format of ["csv", "xlsx"] as const) {
    for (const importType of ["training_plans", "competition_results"] as const) {
      it.each([athlete, coach, observer])(`${format} ${importType} preserves existing cloud identities on repeat import by %s`, async (actor) => {
        let data = loadData(actor);
        data.plan = [fromCloudTraining(cloudRow, actor)];
        const user = data.users[0];
        const name = [user.profile.firstName, user.profile.lastName].filter(Boolean).join(" ");
        const rows = importType === "training_plans"
          ? [["Datum", "Uhrzeit", "Titel", "Dauer"], ["2026-11-24", "12:00", "Imported new training", "45"]]
          : [["Datum", "Teilnehmer", "Wettkampf", "Fahrzeit", "Strafsekunden"], ["2026-11-24", name, "Import Cup", "99", "2"]];
        const book = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), "Import");
        const file = format === "csv"
          ? new File([rows.map(row => row.join(",")).join("\n")], "import.csv", { type: "text/csv" })
          : new File([XLSX.write(book, { type: "array", bookType: "xlsx" })], "import.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
        const analysis = analyzeWorkbook(await parseImportFile(file), importType);
        for (let round = 0; round < 2; round++) {
          const imported = executeImport(analysis, data, user);
          expect(imported.report.errors).toEqual([]);
          expect(imported.report.createdRows, JSON.stringify({ round, analysis, report: imported.report })).toBe(round === 0 ? 1 : 0);
          if (round === 1) expect(imported.report.skippedRows).toBe(1);
          await persistImportedEntities(importType, data, imported.data, user, club);
          // Reproduce the cache roundtrip and subsequent full snapshot writer.
          saveData(actor, imported.data);
          data = loadData(actor);
          await syncDataSnapshotToCloud(data, { id: actor } as CloudProfile, club);
          const existingWrites = writeTraining.mock.calls.map(([payload]) => payload).filter(payload => payload.id === trainingId);
          expect(existingWrites.length).toBeGreaterThan(0);
          for (const payload of existingWrites) expect(payload).toMatchObject(identity);
          if (importType === "training_plans") {
            const newEntry = data.plan.find(entry => entry.id !== trainingId)!;
            expect(newEntry.createdByUserId).toBe(actor);
            expect(toCloudTraining(newEntry)).toMatchObject({ owner_id: actor, coach_id: actor });
            expect(data.plan).toHaveLength(2);
          } else {
            expect(data.competitions).toHaveLength(1);
            expect(data.competitions[0].athleteId).toBe(actor);
          }
        }
        expect(fetch).not.toHaveBeenCalled();
      });
    }
  }
});
