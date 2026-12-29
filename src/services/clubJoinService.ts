import { getSupabaseClient } from "../lib/supabase";

export type JoinRequest = {
  id: string; user_id: string; club_id: string; club_name: string;
  applicant_name: string | null; status: "pending" | "approved" | "rejected"; can_review: boolean;
};
export const joinStatusLabel: Record<JoinRequest["status"], string> = {
  pending: "Beitritt angefragt – Freigabe ausstehend",
  approved: "Beitritt angenommen",
  rejected: "Beitritt abgelehnt",
};
export function joinErrorMessage(error: unknown): string {
  const message = typeof error === "object" && error !== null && "message" in error ? String(error.message) : "";
  if (message.includes("club_join_forbidden")) return "Du darfst diese Beitrittsanfrage nicht entscheiden. Eine Selbstfreigabe ist nicht möglich.";
  if (message.includes("club_join_existing_assignment")) return "Es besteht bereits eine Vereinszuordnung. Sie wurde nicht verändert.";
  if (message.includes("club_join_already_decided")) return "Die Anfrage wurde bereits entschieden. Bitte aktualisiere die Ansicht.";
  if (message.includes("club_join_invalid_club")) return "Der ausgewählte Verein ist nicht mehr verfügbar.";
  if (message.includes("club_join_email_unconfirmed")) return "Die E-Mail-Adresse muss zuerst bestätigt werden.";
  return "Der Vereinsbeitritt konnte nicht geprüft oder gespeichert werden. Bitte erneut versuchen. Eine Freigabe ist nicht bestätigt.";
}
export async function listJoinRequests(): Promise<JoinRequest[]> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Cloud unavailable");
  const { data, error } = await client.rpc("paddlio_list_join_requests_500" as never);
  if (error) throw error;
  const rows: unknown = data;
  if (!Array.isArray(rows) || rows.some((r) => !r || typeof r.id !== "string" || typeof r.user_id !== "string"
    || typeof r.club_id !== "string" || typeof r.club_name !== "string" || typeof r.can_review !== "boolean"
    || !["pending", "approved", "rejected"].includes(r.status))) throw new Error("Invalid join response");
  return rows as JoinRequest[];
}
export async function reviewJoinRequest(id: string, decision: "approved" | "rejected"): Promise<void> {
  const client = getSupabaseClient();
  if (!client) throw new Error("Cloud unavailable");
  const { data, error } = await client.rpc("paddlio_review_join_500" as never,
    { p_request_id: id, p_decision: decision } as never);
  if (error) throw error;
  if (data !== decision) throw new Error("Unconfirmed join decision");
}
