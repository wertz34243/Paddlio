import { getSupabaseClient } from "../lib/supabase";
import type { Database } from "../lib/database.types";
import type { CloudProfile } from "./profileService";
import { addCloudProfileRole } from "./profileService";

export type CloudTrainerRequest = Database["public"]["Tables"]["trainer_requests"]["Row"];
export type CloudTrainingGroup = Database["public"]["Tables"]["training_groups"]["Row"];
export type CloudGroupMember = Database["public"]["Tables"]["group_members"]["Row"];

// The legacy table declarations lack Supabase's generated relationship metadata.
// Keep this RPC boundary typed without weakening every table/client declaration.
type MembershipFunctions = Database["public"]["Functions"];
const membershipRpc = (client: NonNullable<ReturnType<typeof getSupabaseClient>>) =>
  client.rpc.bind(client) as <N extends keyof MembershipFunctions>(
    name: N, args: MembershipFunctions[N]["Args"],
  ) => PromiseLike<{ data: MembershipFunctions[N]["Returns"] | null; error: unknown }>;

export const listCloudTrainerRequests = async (): Promise<CloudTrainerRequest[]> => {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client.from("trainer_requests").select("*").order("created_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
};

export const createCloudTrainerRequest = async (input: Database["public"]["Tables"]["trainer_requests"]["Insert"]): Promise<CloudTrainerRequest | null> => {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data, error } = await (client.from("trainer_requests") as any).insert(input).select("*").maybeSingle();
  if (error) throw error;
  return data;
};

export const reviewCloudTrainerRequest = async (id: string, status: "approved" | "rejected", reviewerId: string): Promise<void> => {
  const client = getSupabaseClient();
  if (!client) return;

  const { error } = await (client.from("trainer_requests") as any).update({ status, reviewed_by: reviewerId, reviewed_at: new Date().toISOString() }).eq("id", id);
  if (error) throw error;
};

export const approveCloudTrainerRequest = async (request: CloudTrainerRequest, profile: CloudProfile, reviewerId: string): Promise<void> => {
  await addCloudProfileRole(profile, "Coach");
  await reviewCloudTrainerRequest(request.id, "approved", reviewerId);
};

export const listCloudTrainingGroups = async (): Promise<CloudTrainingGroup[]> => {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client.from("training_groups").select("*").order("name", { ascending: true });
  if (error) throw error;
  const groups = (data ?? []) as CloudTrainingGroup[];
  return groups.filter((group) => group.status !== "inactive");
};

export const upsertCloudTrainingGroup = async (input: Database["public"]["Tables"]["training_groups"]["Insert"] & { id?: string }, athleteIds: string[]): Promise<CloudTrainingGroup | null> => {
  const client = getSupabaseClient();
  if (!client) return null;

  // Descriptive edits must never assign a trainer. Assignment is a separate,
  // server-authorized operation; omit legacy coach_id even if a caller sends it.
  const { id, coach_id: _legacyCoachId, ...details } = input;
  const { data, error } = await membershipRpc(client)("paddlio_save_group_500", {
    target_group: id ?? null, details, athlete_ids: [...new Set(athleteIds)],
  });
  if (error) throw error;
  return data;
};

export const setCloudTrainingGroupStatus = async (id: string, status: "active" | "inactive"): Promise<void> => {
  const client = getSupabaseClient();
  if (!client) return;

  const { error } = await membershipRpc(client)("paddlio_save_group_500", {
    target_group: id, details: { status }, athlete_ids: [],
  });
  if (error) throw error;
};

export const listCloudGroupMembers = async (): Promise<CloudGroupMember[]> => {
  const client = getSupabaseClient();
  if (!client) return [];

  const { data, error } = await client.from("group_members").select("*");
  if (error) throw error;
  return data ?? [];
};

export const setCloudGroupMembers = async (groupId: string, athleteIds: string[]): Promise<void> => {
  const client = getSupabaseClient();
  if (!client) return;

  const { error } = await membershipRpc(client)("paddlio_set_group_members_500", {
    target_group: groupId, athlete_ids: [...new Set(athleteIds)],
  });
  if (error) throw error;
};

export const setCloudAthleteGroups = async (athleteId: string, groupIds: string[]): Promise<void> => {
  const client = getSupabaseClient();
  if (!client) return;

  const { error } = await membershipRpc(client)("paddlio_set_athlete_groups_500", {
    target_athlete: athleteId, group_ids: [...new Set(groupIds)],
  });
  if (error) throw error;
};
