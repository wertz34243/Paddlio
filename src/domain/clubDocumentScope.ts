import type { ClubDocument, UserRole } from "./types";

// Display-only conservative check; server RLS remains authoritative.
export const canReadClubDocument = (item: ClubDocument, userId: string, role: UserRole, primaryClubId: string): boolean =>
  Boolean(userId && (item.ownerUserId === userId || item.uploadedByUserId === userId ||
    (item.visibility === "club" && (role === "admin" ||
      (role === "clubAdmin" && primaryClubId && item.clubId === primaryClubId)))));