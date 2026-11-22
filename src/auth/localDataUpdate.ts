import type { PaddleMotionData } from "../domain/types";

export type DataUpdater = PaddleMotionData | ((current: PaddleMotionData | null) => PaddleMotionData | null);

// Acknowledging an already persisted import must not enqueue a full snapshot or
// cancel an earlier pending one. The caller owns the existing sync/queue state.
export function applyLocalDataUpdate(
  current: PaddleMotionData | null,
  updater: DataUpdater,
  save: (next: PaddleMotionData) => void,
  schedule?: (next: PaddleMotionData) => void,
): PaddleMotionData | null {
  const next = typeof updater === "function" ? updater(current) : updater;
  if (next) {
    save(next);
    schedule?.(next);
  }
  return next;
}
