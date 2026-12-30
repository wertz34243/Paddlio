import { getSupabaseClient } from "../lib/supabase";

export type ClubChangeStatus = "pending" | "approved" | "rejected" | "withdrawn";
export type ClubChange = {
  id: string; user_id: string; source_club_name: string | null; target_club_id: string;
  target_club_name: string; applicant_name: string | null; status: ClubChangeStatus;
  keep_old_membership: boolean; can_review: boolean;
};

function client() {
  const instance = getSupabaseClient();
  if (!instance) throw new Error("Cloud nicht verfuegbar. Keine Aktion gespeichert.");
  return instance;
}

export function clubChangeError(error: unknown): string {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  const codes: Array<[string,string]> = [
    ["club_change_athlete_only","Dieser Wechsel ist nur für bestätigte Sportlerkonten möglich. Trainer- und Verwaltungsrollen bitte mit dem Admin klären."],
    ["club_change_legacy_assignment","Der bisherige Verein muss zunächst durch die Verwaltung als Mitgliedschaft bestätigt werden."],
    ["club_change_registration_pending","Deine erste Beitrittsanfrage ist noch offen."],
    ["club_change_pending_exists","Du hast bereits eine offene Wechselanfrage. Du kannst sie zuerst zurückziehen."],
    ["club_change_already_member","Der Verein ist bereits zugeordnet oder benötigt eine gesonderte Rollenprüfung."],
    ["club_change_invalid_club","Der Verein ist nicht mehr verfügbar."],
    ["club_change_profile_conflict","Deine Zuordnung hat sich geändert. Bitte aktualisieren und neu prüfen."],
    ["club_change_forbidden","Du bist für diese Aktion nicht berechtigt."],
    ["club_change_already_decided","Die Anfrage wurde bereits entschieden."],
  ];
  return codes.find(([code]) => message.includes(code))?.[1] ?? "Die Aktion wurde nicht bestätigt. Bitte aktualisieren und erneut prüfen.";
}

export async function listClubChanges(): Promise<ClubChange[]> {
  const {data,error}=await client().rpc("paddlio_list_club_changes_501" as never);
  if(error) throw error;
  const rows: unknown = data;
  if(!Array.isArray(rows)||rows.some((r:any)=>!r||typeof r.id!=="string"||typeof r.user_id!=="string"||
    typeof r.target_club_id!=="string"||typeof r.target_club_name!=="string"||typeof r.keep_old_membership!=="boolean"||
    typeof r.can_review!=="boolean"||!["pending","approved","rejected","withdrawn"].includes(r.status))) throw new Error("Invalid club change response");
  return rows as ClubChange[];
}

export async function requestClubChange(target: string, keepOld: boolean): Promise<string> {
  const {data,error}=await client().rpc("paddlio_request_club_change_501" as never,{p_target:target,p_keep_old:keepOld} as never);
  if(error) throw error;
  if(typeof data!=="string"||!data) throw new Error("Unconfirmed club change request");
  return data;
}

export async function reviewClubChange(id: string, decision: "approved"|"rejected"): Promise<void> {
  const {data,error}=await client().rpc("paddlio_review_club_change_501" as never,{p_request_id:id,p_decision:decision} as never);
  if(error) throw error;
  if(data!==decision) throw new Error("Unconfirmed club change decision");
}

export async function withdrawClubChange(id: string): Promise<void> {
  const {data,error}=await client().rpc("paddlio_withdraw_club_change_501" as never,{p_request_id:id} as never);
  if(error) throw error;
  if(data!==true) throw new Error("Unconfirmed withdrawal");
}

export async function listOwnAthleteClubIds(userId: string): Promise<string[]> {
  const {data,error}=await (client().from("club_memberships") as any).select("club_id").eq("user_id",userId).eq("role","Athlete").eq("status","active");
  if(error) throw error;
  const rows: unknown = data;
  if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.club_id!=="string")) throw new Error("Invalid club memberships");
  return rows.map(r=>r.club_id as string);
}

export async function switchAthleteClub(target: string): Promise<void> {
  const {data,error}=await client().rpc("paddlio_switch_athlete_club_501" as never,{p_target:target} as never);
  if(error) throw error;
  if(data!==target) throw new Error("Unconfirmed active club");
}
