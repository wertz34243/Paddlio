import { getSupabaseClient } from "../lib/supabase";
import { classifySyncWriteError } from "./syncErrorPolicy";
import { captureOfflineQueueLease, assertOfflineQueueLease } from "./offlineQueueService";
import { enqueueSyncChange } from "./syncService";

type CloudWrite = () => Promise<{ error: unknown }>;

export type CloudWriteResult = "synced" | "queued";

export const runCloudWrite = async (
  tableName: string,
  action: "insert" | "update" | "upsert" | "delete",
  payload: Record<string, unknown>,
  write: (client: NonNullable<ReturnType<typeof getSupabaseClient>>) => ReturnType<CloudWrite>,
): Promise<CloudWriteResult> => {
  const lease = captureOfflineQueueLease();
  const client = getSupabaseClient();
  if (!client || typeof navigator !== "undefined" && !navigator.onLine) {
    assertOfflineQueueLease(lease);
    enqueueSyncChange({ tableName, action, payload });
    return "queued";
  }

  try {
    const { error } = await write(client);
    if (error) throw error;
    return "synced";
  } catch (error) {
    if (classifySyncWriteError(error) === "retryable") {
      assertOfflineQueueLease(lease);
    enqueueSyncChange({ tableName, action, payload });
      return "queued";
    }
    throw error;
  }
};
