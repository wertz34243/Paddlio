import { expect, it } from "vitest";
import { mergeImportedData } from "./mergeImportedData";
import type { PaddleMotionData } from "../../domain/types";

const state = (overrides: Record<string, unknown> = {}) => ({ plan: [], training: [], journal: [], competitions: [], competitionStartEntries: [], coachAthletes: [], material: [], coachGroups: [], ...overrides }) as unknown as PaddleMotionData;

it("preserves realtime additions, edits, deletions and unrelated state during an import write", () => {
  const before = state({ journal: [{ id: "edited", title: "old" }, { id: "deleted" }], activeUserId: "before" });
  const imported = { ...before, journal: [{ id: "import" }, ...before.journal] } as PaddleMotionData;
  const current = state({ journal: [{ id: "edited", title: "new" }, { id: "remote" }], activeUserId: "current" });
  const merged = mergeImportedData(current, before, imported);
  expect(merged.journal).toEqual([{ id: "import" }, { id: "edited", title: "new" }, { id: "remote" }]);
  expect(merged.activeUserId).toBe("current");
  expect(current.journal).toHaveLength(2);
});

it("keeps the current version when Realtime already delivered the imported ID", () => {
  const before = state();
  const imported = state({ competitions: [{ id: "race", name: "imported" }] });
  const current = state({ competitions: [{ id: "race", name: "newer server value" }] });
  expect(mergeImportedData(current, before, imported).competitions).toEqual(current.competitions);
  expect(mergeImportedData(current, before, before)).toEqual(current);
});
