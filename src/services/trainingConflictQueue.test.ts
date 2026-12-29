import { beforeEach, expect, it, vi } from 'vitest';
import { enqueueOfflineChange, getTrainingConflicts, readOfflineQueue, setOfflineQueueUser } from './offlineQueueService';
vi.mock('./localFirstCacheService', () => ({getLocalFirstCacheGeneration: () => 'test-generation'}));
vi.mock('../lib/supabase', () => ({getSupabaseClient: () => null}));
beforeEach(() => {
 const store = new Map<string,string>();
 vi.stubGlobal('window', {localStorage:{getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>store.set(key,value),removeItem:(key:string)=>store.delete(key)},dispatchEvent:vi.fn()});
 vi.stubGlobal('CustomEvent', class {constructor(public type:string, public init:unknown){}});
 setOfflineQueueUser('test-owner');
});
it('retains a rejected 45-minute draft when later edits arrive and does not automatically retry it', () => {
 const conflict = {table:'training_plan_items',operation:'upsert' as const,payload:{id:'11111111-1111-4111-8111-111111111111',duration_minutes:45,_base_updated_at:'2026-10-31T10:00:00.123456+00:00'},lastErrorCode:'TRAINING_CONFLICT',conflictServer:{duration_minutes:77,updated_at:'2026-10-31T10:01:00.123456+00:00'}};
 enqueueOfflineChange(conflict);
 enqueueOfflineChange(conflict);
 enqueueOfflineChange({...conflict,lastErrorCode:undefined,conflictServer:undefined,payload:{...conflict.payload,duration_minutes:50}});
 expect(readOfflineQueue()).toHaveLength(2);
 expect(getTrainingConflicts()).toHaveLength(1);
 expect(getTrainingConflicts()[0]).toMatchObject({status:'failed',retryCount:5,payload:{duration_minutes:45},conflictServer:{duration_minutes:77}});
});
