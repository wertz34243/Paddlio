import { getSupabaseClient } from "../lib/supabase";
import { getSyncQueueStats } from "./syncService";

type AdminContext = {
  id: string;
  roles: string[];
  status: string;
  club_id: string | null;
  active_club_id: string | null;
};

const contextColumns = "id,roles,status,club_id,active_club_id";

export const canSelectAdminClubContext = (actorId: string | undefined, profile: Pick<AdminContext, "id" | "roles" | "status"> | null): boolean =>
  Boolean(actorId && profile?.id === actorId && profile.status === "active" && profile.roles.includes("Admin"));

const ensureQueueEmpty = () => {
  if (getSyncQueueStats().total !== 0) throw new Error("Bitte zuerst alle offenen Synchronisierungen abschließen.");
};

export async function selectOwnAdminClubContext(actorId: string, clubId: string): Promise<AdminContext> {
  const client = getSupabaseClient();
  if (!client || !actorId || !clubId) throw new Error("Vereinskontext ist nicht verfügbar.");
  ensureQueueEmpty();
  const auth = await client.auth.getUser();
  if (auth.error || auth.data.user?.id !== actorId) throw new Error("Bitte erneut mit deinem Admin-Konto anmelden.");
  // Server column active_club_id is newer than the generated client types.
  const readContext = () => (client.from("profiles") as any).select(contextColumns).eq("id", actorId).maybeSingle();
  const before = await readContext();
  const original = before.data as AdminContext | null;
  if (before.error || !original || !canSelectAdminClubContext(actorId, original)) {
    throw new Error("Nur ein bestätigter globaler Admin kann seinen eigenen Vereinskontext wechseln.");
  }
  const club = await client.from("clubs").select("id,status").eq("id", clubId).eq("status", "active").maybeSingle();
  const selectedClub = club.data as { id: string; status: string } | null;
  if (club.error || !selectedClub || selectedClub.id !== clubId || selectedClub.status !== "active") {
    throw new Error("Der gewählte Verein ist nicht als aktiver Verein bestätigt.");
  }
  ensureQueueEmpty();
  // This is a context selection, not a membership or authorization change.
  let write = (client.from("profiles") as any)
    .update({ club_id: clubId, active_club_id: clubId })
    .eq("id", actorId).eq("status", "active").contains("roles", ["Admin"]);
  write = original.club_id === null ? write.is("club_id", null) : write.eq("club_id", original.club_id);
  write = original.active_club_id === null ? write.is("active_club_id", null) : write.eq("active_club_id", original.active_club_id);
  const updated = await write.select(contextColumns).maybeSingle();
  const valid = (row: AdminContext | null) =>
    row && canSelectAdminClubContext(actorId, row) && row.club_id === clubId && row.active_club_id === clubId
      && [...row.roles].sort().join("|") === [...original.roles].sort().join("|");
  if (updated.error || !valid(updated.data)) {
    throw new Error("Der Server hat den Vereinswechsel nicht bestätigt. Bitte aktualisieren und erneut prüfen.");
  }
  const confirmed = await readContext();
  if (confirmed.error || !valid(confirmed.data)) {
    throw new Error("Der gewählte Kontext konnte nicht erneut bestätigt werden. Bitte aktualisieren.");
  }
  return confirmed.data as AdminContext;
}