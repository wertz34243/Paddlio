import type { PaddleMotionData } from "../domain/types";

export type LocalFirstCacheMetadata = {
  userId: string;
  cacheKey: string;
  cachedAt: string;
  version: number;
};

const DB_NAME = "paddlio-local-first";
const DB_VERSION = 2;
const STORE_NAME = "cache";
const GUARD_STORE = "session-guard";
const CACHE_VERSION = 2;
const GUARD_PREFIX = "paddlio_cache_guard:";
type Guard = { userId: string; generation: string; sessionId: string; active: boolean };
type Mirror = { generation: string; state: "active" | "pending" | "revoked" };
const leases = new Map<string, Guard>();
const legacyReaders = new Set<string>();
const denied = () => new Error("Lokale Cache-Sitzung ist abgemeldet oder nicht verfügbar.");
const hasIndexedDb = (): boolean => typeof indexedDB !== "undefined";
const mirrorKey = (userId: string) => GUARD_PREFIX + userId;
const readMirror = (userId: string): Mirror | null => {
  const raw = window.localStorage.getItem(mirrorKey(userId));
  if (raw === null) return null;
  const mirror = JSON.parse(raw) as Mirror;
  if (!mirror.generation || !["active", "pending", "revoked"].includes(mirror.state)) throw denied();
  return mirror;
};
const writeMirror = (userId: string, mirror: Mirror) => window.localStorage.setItem(mirrorKey(userId), JSON.stringify(mirror));
const sameMirror = (a: Mirror | null, b: Mirror | null) => a?.generation === b?.generation && a?.state === b?.state;
const current = (lease: Guard): boolean => {
  try {
    const mirror = readMirror(lease.userId);
    return leases.get(lease.userId) === lease && mirror?.state === "active" && mirror.generation === lease.generation;
  } catch { return false; }
};

export const getLocalFirstCacheGeneration = (userId: string): string | null => {
  const lease = leases.get(userId);
  return lease && current(lease) ? lease.generation : null;
};
export const isLocalFirstCacheBlocked = (userId: string): boolean => !getLocalFirstCacheGeneration(userId);
export const mayReadLegacyLocalFirstCache = (userId: string): boolean => !isLocalFirstCacheBlocked(userId) && legacyReaders.has(userId);
export const isLocalFirstCacheGuardKey = (key: string | null, userId: string): boolean => key === null || key === mirrorKey(userId);
export const forgetLocalFirstCacheSession = (userId: string): void => {
  // Retain a revoked local binding so this running tab cannot silently join a
  // newer session for the same account. Only explicit sign-in may replace it.
  const lease = leases.get(userId);
  if (lease) leases.set(userId, { ...lease, active: false, generation: "" });
  else leases.set(userId, { userId, generation: "", sessionId: "", active: false });
  legacyReaders.delete(userId);
};

const openLocalFirstDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    if (!hasIndexedDb()) { reject(denied()); return; }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    let expired = false;
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "cacheKey" });
      if (!db.objectStoreNames.contains(GUARD_STORE)) db.createObjectStore(GUARD_STORE, { keyPath: "userId" });
    };
    request.onblocked = () => { expired = true; reject(denied()); };
    request.onsuccess = () => {
      const db = request.result;
      if (expired) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error ?? denied());
  });

// Every guard decision and data mutation uses the same IndexedDB transaction.
// An already-queued write precedes a purge (and is deleted), or follows it
// (and is refused). A per-tab boolean or BroadcastChannel alone cannot do this.
const transact = async <T>(
  mode: IDBTransactionMode,
  action: (cache: IDBObjectStore, guard: IDBObjectStore, result: (value: T) => void, fail: (error?: unknown) => void) => void,
): Promise<T> => {
  const db = await openLocalFirstDb();
  return new Promise<T>((resolve, reject) => {
    let transaction: IDBTransaction;
    try { transaction = db.transaction([STORE_NAME, GUARD_STORE], mode); }
    catch (error) { db.close(); reject(error); return; }
    let value: T;
    let failure: unknown;
    const fail = (error: unknown = denied()) => {
      failure = error;
      try { transaction.abort(); } catch { db.close(); reject(error); }
    };
    transaction.oncomplete = () => { db.close(); resolve(value); };
    transaction.onabort = transaction.onerror = () => { db.close(); reject(failure ?? transaction.error ?? denied()); };
    try { action(transaction.objectStore(STORE_NAME), transaction.objectStore(GUARD_STORE), (v) => { value = v; }, fail); }
    catch (error) { fail(error); }
  });
};

const deleteUserRecords = (cache: IDBObjectStore, userId: string) => {
  const cursor = cache.openCursor();
  cursor.onsuccess = () => {
    const entry = cursor.result;
    if (!entry) return;
    if (entry.value?.userId === userId) entry.delete();
    entry.continue();
  };
};

export const localFirstCacheKey = (userId: string, scope = "app-data"): string => `${userId}:${scope}`;

// Attach is for a verified current auth session. The session-id claim binds a
// new tab to the same Supabase login; old login events cannot reopen a guard.
export const attachLocalFirstCache = async (userId: string, sessionId: string): Promise<boolean> => {
  if (!sessionId) return false;
  const existing = leases.get(userId);
  if (existing) return existing.sessionId === sessionId && current(existing);
  try {
    const observed = readMirror(userId);
    if (observed && observed.state !== "active") return false;
    const outcome = await transact<{ lease: Guard; fresh: boolean }>("readwrite", (cache, guard, done, fail) => {
      const request = guard.get(userId);
      request.onsuccess = () => {
        if (!sameMirror(readMirror(userId), observed)) { fail(); return; }
        const stored = request.result as Guard | undefined;
        if (stored) {
          if (!stored.active || stored.sessionId !== sessionId || observed?.generation !== stored.generation) { fail(); return; }
          done({ lease: stored, fresh: false });
          return;
        }
        if (observed) { fail(); return; }
        const lease: Guard = { userId, sessionId, generation: crypto.randomUUID(), active: true };
        guard.put(lease);
        deleteUserRecords(cache, userId); // unversioned IndexedDB records cannot prove this login
        done({ lease, fresh: true });
      };
    });
    if (!sameMirror(readMirror(userId), observed)) return false;
    if (outcome.fresh) writeMirror(userId, { generation: outcome.lease.generation, state: "active" });
    // Another attach/purge might have installed a binding while the DB was open.
    if (leases.has(userId)) return false;
    leases.set(userId, outcome.lease);
    if (outcome.fresh) legacyReaders.add(userId);
    return current(outcome.lease);
  } catch { return false; }
};

// Called only after an explicit successful sign-in/auto-confirmed sign-up.
export const resumeLocalFirstCache = async (userId: string, sessionId: string): Promise<void> => {
  if (!sessionId) throw denied();
  const generation = crypto.randomUUID();
  const transition: Mirror = { generation, state: "pending" };
  forgetLocalFirstCacheSession(userId);
  writeMirror(userId, transition);
  const lease: Guard = { userId, sessionId, generation, active: true };
  await transact<void>("readwrite", (cache, guard, done, fail) => {
    if (!sameMirror(readMirror(userId), transition)) { fail(); return; }
    guard.put(lease);
    deleteUserRecords(cache, userId);
    done(undefined);
  });
  if (!sameMirror(readMirror(userId), transition)) throw denied();
  writeMirror(userId, { generation, state: "active" });
  leases.set(userId, lease);
};

const guardedOperation = async <T>(
  lease: Guard,
  mode: IDBTransactionMode,
  action: (cache: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> => {
  if (!current(lease)) throw denied();
  const value = await transact<T>(mode, (cache, guard, done, fail) => {
    const request = guard.get(lease.userId);
    request.onsuccess = () => {
      const stored = request.result as Guard | undefined;
      if (!stored?.active || stored.generation !== lease.generation || stored.sessionId !== lease.sessionId || !current(lease)) { fail(); return; }
      try { action(cache, done); } catch (error) { fail(error); }
    };
  });
  if (!current(lease)) throw denied();
  return value;
};

export const writeLocalFirstCache = async (
  userId: string, data: PaddleMotionData, scope = "app-data",
): Promise<LocalFirstCacheMetadata> => {
  // Capture before the first await: a queued stale operation must not pick up a
  // new generation after re-login, including in the same JavaScript context.
  const lease = leases.get(userId);
  if (!lease || !current(lease)) throw denied();
  const metadata = { userId, cacheKey: localFirstCacheKey(userId, scope), cachedAt: new Date().toISOString(), version: CACHE_VERSION };
  await guardedOperation<void>(lease, "readwrite", (cache, done) => {
    cache.put({ ...metadata, generation: lease.generation, data });
    done(undefined);
  });
  return metadata;
};

const readRecord = async (userId: string, scope: string): Promise<any | null> => {
  const lease = leases.get(userId);
  if (!lease || !current(lease)) return null;
  try {
    return await guardedOperation<any | null>(lease, "readonly", (cache, done) => {
      const request = cache.get(localFirstCacheKey(userId, scope));
      request.onsuccess = () => done(request.result?.generation === lease.generation ? request.result : null);
    });
  } catch { return null; }
};
export const readLocalFirstCache = async <T = PaddleMotionData>(userId: string, scope = "app-data"): Promise<T | null> =>
  (await readRecord(userId, scope))?.data ?? null;
export const readLocalFirstCacheMetadata = async (userId: string, scope = "app-data"): Promise<LocalFirstCacheMetadata | null> => {
  const record = await readRecord(userId, scope);
  if (!record) return null;
  return { userId: record.userId, cacheKey: record.cacheKey, cachedAt: record.cachedAt, version: record.version };
};

export const purgeLocalFirstCache = (userId: string): Promise<void> => {
  if (!getLocalFirstCacheGeneration(userId)) return Promise.reject(denied());
  const generation = crypto.randomUUID();
  forgetLocalFirstCacheSession(userId);
  // Synchronously deny the legacy/localStorage mirror and offline queue in
  // other tabs before any auth/network await. Persist revocation in IDB and
  // delete every scoped record in the same transaction, or fail closed.
  try { writeMirror(userId, { generation, state: "revoked" }); }
  catch (error) { return Promise.reject(error); }
  return transact<void>("readwrite", (cache, guard, done, fail) => {
    if (!sameMirror(readMirror(userId), { generation, state: "revoked" })) { fail(); return; }
    guard.put({ userId, sessionId: "", generation, active: false });
    deleteUserRecords(cache, userId);
    done(undefined);
  });
};
