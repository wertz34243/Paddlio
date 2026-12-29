import { getLocalFirstCacheGeneration } from "./localFirstCacheService";
import type { PaddleMotionData } from "../domain/types";
import type { CloudProfile } from "./profileService";
import { upsertCloudTraining, upsertCloudFeedback, toCloudFeedback } from "./trainingService";
import { upsertCloudJournalEntry } from "./journalService";
import { upsertCloudTrainingTemplate } from "./trainingTemplateService";
import { upsertCloudGoal } from "./goalService";
import { upsertCloudCompetition } from "./competitionService";
import { upsertCloudCompetitionStartEntry } from "./competitionStartService";
import {
  calculatePersonalBests,
  upsertCloudBetaReadinessCheck,
  upsertCloudExternalConnection,
  upsertCloudExternalTrainingSession,
  upsertCloudPersonalBest,
  upsertCloudResultImport,
} from "./resultsReadinessService";
import { upsertCloudBetaFeedback, upsertCloudBetaTester } from "./betaService";
import { upsertCloudMaterial } from "./materialService";
import { upsertCloudSmartCoachRecommendation } from "./smartCoachService";
import {
  upsertCloudClubBoat,
  upsertCloudClubDocument,
  upsertCloudClubEvent,
  upsertCloudClubMaterial,
  upsertCloudClubMessage,
  upsertCloudClubSettings,
} from "./clubPortalService";
import {
  upsertCloudClubPost,
  upsertCloudDirectMessage,
  upsertCloudFileAttachment,
  upsertCloudGroupMessage,
  upsertCloudTask,
  upsertCloudTaskAssignment,
  upsertCloudTrainingAttendance,
} from "./communicationService";

const migrationKey = (userId: string): string => `paddlio_cloud_migration_${userId}`;

export const isCloudMigrationCompleted = (userId: string): boolean =>
  window.localStorage.getItem(migrationKey(userId)) === "true";

export const markCloudMigrationCompleted = (userId: string): void => {
  window.localStorage.setItem(migrationKey(userId), "true");
};

export const migrateLocalDataToCloud = async (userId: string, data: PaddleMotionData, profile: CloudProfile, clubId?: string): Promise<number> => {
  if (isCloudMigrationCompleted(userId)) return 0;
  const generation = getLocalFirstCacheGeneration(userId);
  const migrated = await syncDataSnapshotToCloud(data, profile, clubId);
  if (!generation || getLocalFirstCacheGeneration(userId) !== generation) throw new Error("Lokale Sitzung gesperrt.");
  markCloudMigrationCompleted(userId);
  return migrated;
};

export const syncDataSnapshotToCloud = async (
  data: PaddleMotionData,
  profile: CloudProfile,
  clubId?: string,
): Promise<number> => {
  const generation = getLocalFirstCacheGeneration(profile.id);
  const assertCurrent = () => { if (!generation || generation !== getLocalFirstCacheGeneration(profile.id)) throw new Error("Lokale Sitzung gesperrt."); };
  let migrated = 0;

  for (const entry of data.plan.filter((item) => !item.deletedAt)) {
    assertCurrent();
    await upsertCloudTraining({ ...entry, ownerUserId: entry.ownerUserId || profile.id, clubId: entry.clubId || clubId || "" });
    migrated += 1;
  }
  for (const feedback of data.trainingFeedback) {
    // Read permission does not grant authorship: never replay a recipient's feedback.
    const payload = toCloudFeedback(feedback);
    if (payload.author_id !== profile.id) continue;
    assertCurrent();
    await upsertCloudFeedback(feedback);
    migrated += 1;
  }
  for (const entry of data.journal) {
    // Shared read access is not permission to claim another athlete's journal.
    if (entry.athleteId !== profile.id) continue;
    assertCurrent();
    await upsertCloudJournalEntry(entry);
    migrated += 1;
  }
  for (const template of data.trainingTemplates) {
    assertCurrent();
    await upsertCloudTrainingTemplate({ ...template, ownerUserId: template.ownerUserId || profile.id, clubId: template.clubId || clubId });
    migrated += 1;
  }
  for (const goal of data.goals) {
    assertCurrent();
    await upsertCloudGoal(goal);
    migrated += 1;
  }
  for (const competition of data.competitions) {
    if (competition.athleteId !== profile.id) continue;
    assertCurrent();
    await upsertCloudCompetition({
      ...competition,
      createdBy: competition.createdBy || profile.id,
      clubId: competition.clubId || clubId || "",
    }, clubId);
    migrated += 1;
  }
  for (const entry of data.competitionStartEntries ?? []) {
    assertCurrent();
    await upsertCloudCompetitionStartEntry(entry);
    migrated += 1;
  }
  const personalBests = data.personalBests.length > 0 ? data.personalBests : calculatePersonalBests(data.competitions);
  for (const item of personalBests) {
    assertCurrent();
    await upsertCloudPersonalBest(item);
    migrated += 1;
  }
  for (const item of data.resultImports) {
    assertCurrent();
    await upsertCloudResultImport(item);
    migrated += 1;
  }
  for (const item of data.externalConnections) {
    assertCurrent();
    await upsertCloudExternalConnection(item);
    migrated += 1;
  }
  for (const item of data.externalTrainingSessions) {
    assertCurrent();
    await upsertCloudExternalTrainingSession(item);
    migrated += 1;
  }
  for (const item of data.betaReadinessChecks) {
    assertCurrent();
    await upsertCloudBetaReadinessCheck(item);
    migrated += 1;
  }
  for (const item of data.betaFeedback) {
    assertCurrent();
    await upsertCloudBetaFeedback(item);
    migrated += 1;
  }
  for (const item of data.betaTesters) {
    assertCurrent();
    await upsertCloudBetaTester(item);
    migrated += 1;
  }
  for (const material of data.material) {
    assertCurrent();
    await upsertCloudMaterial(material);
    migrated += 1;
  }
  for (const recommendation of data.smartCoachRecommendations) {
    assertCurrent();
    await upsertCloudSmartCoachRecommendation(recommendation);
    migrated += 1;
  }
  for (const item of data.clubMaterial) {
    assertCurrent();
    await upsertCloudClubMaterial(item);
    migrated += 1;
  }
  for (const boat of data.clubBoats) {
    assertCurrent();
    await upsertCloudClubBoat(boat);
    migrated += 1;
  }
  for (const event of data.clubEvents) {
    assertCurrent();
    await upsertCloudClubEvent(event);
    migrated += 1;
  }
  for (const document of data.clubDocuments) {
    assertCurrent();
    await upsertCloudClubDocument(document);
    migrated += 1;
  }
  for (const message of data.clubMessages) {
    assertCurrent();
    await upsertCloudClubMessage(message);
    migrated += 1;
  }
  for (const settings of data.clubSettings) {
    assertCurrent();
    await upsertCloudClubSettings(settings);
    migrated += 1;
  }
  for (const message of data.directMessages) {
    assertCurrent();
    await upsertCloudDirectMessage(message);
    migrated += 1;
  }
  for (const message of data.groupMessages) {
    assertCurrent();
    await upsertCloudGroupMessage(message);
    migrated += 1;
  }
  for (const post of data.clubPosts) {
    assertCurrent();
    await upsertCloudClubPost(post);
    migrated += 1;
  }
  for (const task of data.tasks) {
    assertCurrent();
    await upsertCloudTask(task);
    migrated += 1;
  }
  for (const assignment of data.taskAssignments) {
    assertCurrent();
    await upsertCloudTaskAssignment(assignment);
    migrated += 1;
  }
  for (const attendance of data.trainingAttendance) {
    assertCurrent();
    await upsertCloudTrainingAttendance(attendance);
    migrated += 1;
  }
  for (const attachment of data.fileAttachments) {
    assertCurrent();
    await upsertCloudFileAttachment(attachment);
    migrated += 1;
  }

  return migrated;
};
