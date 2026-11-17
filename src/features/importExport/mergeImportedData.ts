import type { PaddleMotionData } from "../../domain/types";

// Imports only add rows. Apply those additions to the latest state after the
// asynchronous cloud write, never replace it with the pre-write snapshot.
export function mergeImportedData(current: PaddleMotionData, before: PaddleMotionData, imported: PaddleMotionData): PaddleMotionData {
  const next = { ...current };
  const keys = ["plan", "training", "journal", "competitions", "competitionStartEntries", "coachAthletes", "material", "coachGroups"] as const;
  for (const key of keys) {
    const previousIds = new Set(before[key].map(row => row.id));
    const currentIds = new Set(current[key].map(row => row.id));
    const additions = imported[key].filter(row => !previousIds.has(row.id) && !currentIds.has(row.id));
    if (additions.length) Object.assign(next, { [key]: [...additions, ...current[key]] });
  }
  return next;
}
