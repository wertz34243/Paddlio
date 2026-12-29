import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as XLSX from "@e965/xlsx";
import { applyLocalDataUpdate } from "./localDataUpdate";
import { loadData, saveData } from "../data/storage";
import { analyzeWorkbook, executeImport } from "../features/importExport/engine";
import { parseImportFile } from "../features/importExport/parser";
import { mergeImportedData } from "../features/importExport/mergeImportedData";
import { persistImportedEntities } from "../services/importPersistenceService";
import { fromCloudFeedback, fromCloudTraining, toCloudFeedback, toCloudTraining } from "../services/trainingService";
import { readOfflineQueue, setOfflineQueueUser, writeOfflineQueue } from "../services/offlineQueueService";

const { writeCompetition, backend } = vi.hoisted(() => ({ writeCompetition: vi.fn(), backend: vi.fn(() => { throw Error("Unexpected backend write"); }) }));
vi.mock("../services/competitionService", () => ({ upsertCloudCompetition: writeCompetition }));
vi.mock("../lib/supabase", () => ({ getSupabaseClient: () => ({ from: backend }) }));
vi.mock("../services/localFirstCacheService", () => ({ writeLocalFirstCache: vi.fn().mockResolvedValue(undefined), isLocalFirstCacheBlocked: vi.fn().mockReturnValue(false), getLocalFirstCacheGeneration: vi.fn().mockReturnValue("test-generation"), mayReadLegacyLocalFirstCache: vi.fn().mockReturnValue(true) }));
const actor = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const coach = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const training = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const save = (data: ReturnType<typeof loadData>) => saveData(actor, data);
beforeEach(() => {
  vi.clearAllMocks(); writeCompetition.mockResolvedValue(undefined);
  const storage = new Map<string,string>();
  vi.stubGlobal("window", { localStorage: { getItem: (k:string) => storage.get(k) ?? null, setItem: (k:string,v:string) => storage.set(k,v), removeItem: (k:string) => storage.delete(k) }, dispatchEvent: vi.fn() });
  vi.stubGlobal("CustomEvent", class { constructor(public type:string) {} });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("fetch", vi.fn(() => { throw Error("Network forbidden"); }));
  window.localStorage.setItem(`paddlio_data_${actor}`, "null");
  setOfflineQueueUser(actor); writeOfflineQueue([]);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function existing() {
  const data = loadData(actor);
  data.plan = [fromCloudTraining({ id:training,owner_id:coach,coach_id:coach,assigned_athlete_id:actor,title:"Existing",date:"2026-11-23",duration_minutes:60,status:"planned",updated_at:"2026-11-21T10:00:00Z" },actor)];
  data.trainingFeedback = [fromCloudFeedback({ id:"cccccccc-cccc-4ccc-8ccc-cccccccccccc",training_plan_item_id:training,athlete_id:actor,coach_id:coach,author_id:actor,feedback_type:"athlete",sleep:6,comment:"Existing feedback",updated_at:"2026-11-21T10:00:00Z" })];
  return data;
}
async function analysis(data: ReturnType<typeof loadData>, format: "csv" | "xlsx") {
  const user=data.users[0]; const rows=[["Datum","Teilnehmer","Wettkampf","Fahrzeit","Strafsekunden"],["2026-11-24",[user.profile.firstName,user.profile.lastName].filter(Boolean).join(" "),"Local regression Cup","99","2"]];
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet(rows),"Import");
  const file=new File([format==="csv"?rows.map(r=>r.join(",")).join("\n"):XLSX.write(book,{type:"array",bookType:"xlsx"})],`import.${format}`);
  return analyzeWorkbook(await parseImportFile(file),"competition_results");
}
it.each(["csv","xlsx"] as const)("%s persisted competition import, reload and repeat never write unchanged feedback", async format => {
  let data=existing();const original=toCloudFeedback(data.trainingFeedback[0]);const a=await analysis(data,format);
  for(let round=0;round<2;round++) {
    const before=data;const imported=executeImport(a,before,before.users[0]);
    expect(imported.report.createdRows).toBe(round===0?1:0);
    expect(await persistImportedEntities("competition_results",before,imported.data,before.users[0])).toBe(round===0?1:0);
    data=applyLocalDataUpdate(data,current=>mergeImportedData(current!,before,imported.data),save)!;
    data=loadData(actor);
    expect(data.competitions).toHaveLength(1);
    expect(toCloudFeedback(data.trainingFeedback[0])).toEqual(original);
    expect(toCloudTraining(data.plan[0])).toMatchObject({coach_id:coach,owner_id:coach,assigned_athlete_id:actor});
  }
  expect(writeCompetition).toHaveBeenCalledTimes(1);
  expect(backend).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
});
it("preserves an earlier pending sync and concurrent feedback edit across import acknowledgement", async () => {
  vi.useFakeTimers();const before=existing();const a=await analysis(before,"csv");const imported=executeImport(a,before,before.users[0]);
  await persistImportedEntities("competition_results",before,imported.data,before.users[0]);
  const edited={...before,trainingFeedback:[{...before.trainingFeedback[0],comment:"Real concurrent edit"}]};
  const flush=vi.fn();const schedule=vi.fn(next=>setTimeout(()=>flush(next),900));
  const current=applyLocalDataUpdate(before,edited,save,schedule)!;
  const result=applyLocalDataUpdate(current,latest=>mergeImportedData(latest!,before,imported.data),save)!;
  expect(result.trainingFeedback[0].comment).toBe("Real concurrent edit");
  expect(schedule).toHaveBeenCalledTimes(1);expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(900);expect(flush).toHaveBeenCalledExactlyOnceWith(edited);
  expect(loadData(actor).competitions).toHaveLength(1);
  expect(backend).not.toHaveBeenCalled();
});
it("keeps pending offline changes and conflict versions intact after import and reload", async () => {
  const before=existing();const imported=executeImport(await analysis(before,"csv"),before,before.users[0]);
  await persistImportedEntities("competition_results",before,imported.data,before.users[0]);
  writeOfflineQueue([{id:"conflict",table:"training_plan_items",operation:"upsert",payload:{id:training,_base_updated_at:"2026-11-20T10:00:00Z",duration_minutes:45},createdAt:"2026-11-21T10:00:00Z",retryCount:1,status:"failed",lastErrorCode:"TRAINING_CONFLICT",conflictServer:{id:training,updated_at:"2026-11-21T10:00:00Z",duration_minutes:77},userId:actor}]);
  writeOfflineQueue([...readOfflineQueue(), {id:"pending",table:"training_plan_items",operation:"upsert",payload:{id:"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",duration_minutes:30},createdAt:"2026-11-21T11:00:00Z",retryCount:0,status:"pending",userId:actor}]);
  const queue=readOfflineQueue();vi.stubGlobal("navigator",{onLine:false});
  applyLocalDataUpdate(before,current=>mergeImportedData(current!,before,imported.data),save);
  loadData(actor);expect(readOfflineQueue()).toEqual(queue);
  expect(readOfflineQueue()[0].payload._base_updated_at).toBe("2026-11-20T10:00:00Z");
  expect(backend).not.toHaveBeenCalled();
});
