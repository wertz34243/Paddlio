import { createId } from "../../data/storage";
import { formatLocalDateOnly, getWeekdayFromDate, parseLocalDateOnly } from "../../domain/trainingPlan";
import type {
  BoatClass,
  CoachAthlete,
  CoachGroup,
  Competition,
  CompetitionStartEntry,
  MaterialCategory,
  PaddleMotionData,
  PlanEntry,
  TrainingArea,
  TrainingIntensity,
  TrainingPlanType,
  TrainingJournalEntry,
  TrainingSession,
  User,
} from "../../domain/types";
import { detectTargetField, importTypeLabels, requiredFieldsFor } from "./mappings";
import type { ColumnMapping, ImportAnalysis, ImportField, ImportIssue, ImportPreviewRow, ImportReport, ImportType, ParsedSheet, ParsedWorkbook } from "./types";

export function analyzeWorkbook(workbook: ParsedWorkbook, importType: ImportType, sheetName?: string, headerRow?: number): ImportAnalysis {
  const sheet = workbook.sheets.find((item) => item.name === sheetName) ?? workbook.sheets[0];
  const resolvedHeaderRow = headerRow ?? sheet.detectedHeaderRow;
  const headers = (sheet.rows[resolvedHeaderRow] ?? []).map((header, index) => header || `Spalte ${index + 1}`);
  const dataRows = sheet.rows.slice(resolvedHeaderRow + 1).filter((row) => row.some(Boolean));
  const mappings = buildMappings(headers, dataRows, importType);
  const previewRows = dataRows.map((row, index) => buildPreviewRow(row, index + resolvedHeaderRow + 2, headers, mappings, importType));
  const validRows = previewRows.filter((row) => row.status === "valid").length;
  const warningRows = previewRows.filter((row) => row.status === "warning").length;
  const errorRows = previewRows.filter((row) => row.status === "error").length;
  const confidence = mappings.length ? mappings.reduce((sum, item) => sum + item.confidence, 0) / mappings.length : 0;

  return {
    importType,
    fileName: workbook.fileName,
    fileFormat: workbook.fileFormat,
    sheetName: sheet.name,
    headerRow: resolvedHeaderRow,
    headers,
    dataRows,
    mappings,
    previewRows,
    totalRows: previewRows.length,
    validRows,
    warningRows,
    errorRows,
    confidence,
    warnings: workbook.warnings,
  };
}

export function updateAnalysisMapping(analysis: ImportAnalysis, sourceIndex: number, targetField: ImportField): ImportAnalysis {
  const mappings = analysis.mappings.map((mapping) => mapping.sourceIndex === sourceIndex ? { ...mapping, targetField, confidence: targetField === "ignore" ? 0 : 1 } : mapping);
  const previewRows = analysis.dataRows.map((row, index) => buildPreviewRow(row, index + analysis.headerRow + 2, analysis.headers, mappings, analysis.importType));
  return {
    ...analysis,
    mappings,
    previewRows,
    validRows: previewRows.filter((row) => row.status === "valid").length,
    warningRows: previewRows.filter((row) => row.status === "warning").length,
    errorRows: previewRows.filter((row) => row.status === "error").length,
  };
}

function buildMappings(headers: string[], rows: string[][], importType: ImportType): ColumnMapping[] {
  return headers.map((header, index) => {
    const detection = detectTargetField(header, importType);
    return {
      sourceIndex: index,
      sourceHeader: header,
      targetField: detection.field,
      confidence: detection.confidence,
      sampleValues: rows.slice(0, 3).map((row) => row[index] ?? "").filter(Boolean),
    };
  });
}

function buildPreviewRow(row: string[], rowNumber: number, headers: string[], mappings: ColumnMapping[], importType: ImportType): ImportPreviewRow {
  const original = headers.reduce<Record<string, string>>((acc, header, index) => ({ ...acc, [header]: row[index] ?? "" }), {});
  const transformed: Record<string, unknown> = {};
  mappings.forEach((mapping) => {
    if (mapping.targetField === "ignore") return;
    const value = cleanValue(row[mapping.sourceIndex] ?? "");
    if (!value) return;
    transformed[mapping.targetField] = transformField(mapping.targetField, value);
  });

  normalizeNameFields(transformed);
  const issues = validateTransformed(importType, transformed);
  const status = issues.some((issue) => issue.severity === "error") ? "error" : issues.some((issue) => issue.severity === "warning") ? "warning" : "valid";
  return { rowNumber, original, transformed, issues, status };
}

function cleanValue(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function transformField(field: ImportField, value: string): unknown {
  if (field === "date" || field === "birthDate") return parseDateValue(value);
  if (field === "durationMinutes") return parseDurationMinutes(value);
  if (field === "rawTime") return parseTimeSeconds(value);
  if (field === "penaltySeconds" || field === "rank" || field === "startNumber" || field === "run") return parseInteger(value);
  if (field === "boatClass") return normalizeBoatClass(value);
  return value;
}

function normalizeNameFields(transformed: Record<string, unknown>) {
  const fullName = String(transformed.fullName ?? "").trim();
  if (fullName && (!transformed.firstName || !transformed.lastName)) {
    if (fullName.includes(",")) {
      const [lastName, firstName] = fullName.split(",").map((part) => part.trim());
      transformed.firstName = transformed.firstName || firstName || "";
      transformed.lastName = transformed.lastName || lastName || "";
    } else {
      const parts = fullName.split(" ");
      transformed.firstName = transformed.firstName || parts.slice(0, -1).join(" ") || parts[0] || "";
      transformed.lastName = transformed.lastName || parts.slice(-1)[0] || "";
    }
  }
}

function validateTransformed(importType: ImportType, transformed: Record<string, unknown>): ImportIssue[] {
  const issues: ImportIssue[] = [];
  requiredFieldsFor(importType).forEach((field) => {
    if (!transformed[field] && transformed[field] !== 0) {
      issues.push({ severity: "error", field, message: `Pflichtfeld fehlt: ${field}` });
    }
  });
  const email = String(transformed.email ?? "");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issues.push({ severity: "warning", field: "email", message: "E-Mail wirkt ungültig." });
  const duration = Number(transformed.durationMinutes ?? 0);
  if (duration > 360) issues.push({ severity: "warning", field: "durationMinutes", message: "Ungewöhnlich lange Dauer." });
  const penalty = Number(transformed.penaltySeconds ?? 0);
  if (penalty < 0) issues.push({ severity: "error", field: "penaltySeconds", message: "Strafsekunden dürfen nicht negativ sein." });
  return issues;
}

export function executeImport(analysis: ImportAnalysis, data: PaddleMotionData, user: User): { data: PaddleMotionData; report: ImportReport } {
  const timestamp = new Date().toISOString();
  const validRows = analysis.previewRows.filter((row) => row.status !== "error");
  let createdRows = 0;
  let skippedRows = 0;
  let nextData = data;
  const runtimeErrors: ImportIssue[] = [];

  validRows.forEach((row) => {
    const result = applyRow(analysis.importType, row, nextData, user, timestamp);
    nextData = result.data;
    if (result.created) createdRows += 1;
    if (result.skipped) skippedRows += 1;
    if (result.error) runtimeErrors.push(result.error);
  });

  return {
    data: nextData,
    report: {
      id: createId("import-job"),
      userId: user.userId,
      clubId: user.profile.club || "",
      importType: analysis.importType,
      sourceType: "file",
      fileName: analysis.fileName,
      fileFormat: analysis.fileFormat,
      status: runtimeErrors.length > 0 && createdRows === 0 ? "failed" : "imported",
      totalRows: analysis.totalRows,
      validRows: analysis.validRows,
      warningRows: analysis.warningRows,
      errorRows: analysis.errorRows + runtimeErrors.length,
      createdRows,
      updatedRows: 0,
      skippedRows,
      errors: [...analysis.previewRows.flatMap((row) => row.issues.filter((issue) => issue.severity === "error")), ...runtimeErrors],
      warnings: analysis.previewRows.flatMap((row) => row.issues.filter((issue) => issue.severity === "warning")),
      startedAt: timestamp,
      completedAt: new Date().toISOString(),
    },
  };
}

function applyRow(importType: ImportType, row: ImportPreviewRow, data: PaddleMotionData, user: User, timestamp: string): { data: PaddleMotionData; created?: boolean; skipped?: boolean; error?: ImportIssue } {
  const value = row.transformed;
  if (importType === "start_lists") {
    const competitionName = String(value.title ?? "").trim().toLowerCase();
    const competitionDate = String(value.date ?? "");
    const matchingCompetitions = data.competitions.filter((item) =>
      (item.name || item.location).trim().toLowerCase() === competitionName
      && (!competitionDate || item.date === competitionDate));
    const competition = matchingCompetitions.length === 1 ? matchingCompetitions[0] : undefined;
    if (!competition) return {
      data,
      skipped: true,
      error: {
        severity: "error",
        field: "title",
        message: matchingCompetitions.length > 1
          ? `Zeile ${row.rowNumber}: Mehrere Wettkämpfe haben diesen Namen. Bitte das Datum ergänzen.`
          : `Zeile ${row.rowNumber}: Der angegebene Wettkampf wurde nicht gefunden.`,
      },
    };
    const startNumber = Number(value.startNumber ?? 0);
    const boatClass = normalizeBoatClasses(value.boatClass)[0] ?? "K1";
    const duplicate = data.competitionStartEntries.some((entry) =>
      entry.competitionId === competition.id && entry.startNumber === startNumber && entry.boatClass === boatClass);
    if (duplicate) return { data, skipped: true };
    const displayName = String(value.fullName ?? `${value.firstName ?? ""} ${value.lastName ?? ""}`).trim();
    const athlete = data.coachAthletes.find((item) => item.invitationStatus === "aktiv" && (
      (String(value.email ?? "") && item.email.toLowerCase() === String(value.email).toLowerCase())
      || item.name.trim().toLowerCase() === displayName.toLowerCase()));
    const entry: CompetitionStartEntry = {
      id: crypto.randomUUID(), competitionId: competition.id,
      clubId: competition.clubId || user.profile.club, athleteId: athlete?.id,
      createdBy: user.userId, startNumber, displayName, boatClass,
      ageClass: String(value.ageClass ?? ""), source: "file", createdAt: timestamp, updatedAt: timestamp,
    };
    return { data: { ...data, competitionStartEntries: [entry, ...data.competitionStartEntries] }, created: true };
  }

  if (importType === "athletes" || importType === "club_members") {
    const email = String(value.email ?? "").toLowerCase();
    const name = String(value.fullName ?? `${value.firstName ?? ""} ${value.lastName ?? ""}`).trim();
    const exists = data.coachAthletes.some((athlete) => (email && athlete.email.toLowerCase() === email) || athlete.name.toLowerCase() === name.toLowerCase());
    if (exists) return { data, skipped: true };
    const athlete: CoachAthlete = {
      id: crypto.randomUUID(),
      coachUserId: user.userId,
      clubId: user.profile.club,
      firstName: String(value.firstName ?? ""),
      lastName: String(value.lastName ?? ""),
      email,
      name,
      birthDate: String(value.birthDate ?? ""),
      ageClass: String(value.ageClass ?? "") as CoachAthlete["ageClass"],
      club: String(value.club ?? user.profile.club ?? ""),
      boatClasses: normalizeBoatClasses(value.boatClass),
      paddleSide: "rechts",
      groupId: "",
      groupIds: [],
      goals: "",
      trainerNotes: "",
      notes: "",
      status: "aktiv",
      invitationStatus: "einladung_offen",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    return { data: { ...data, coachAthletes: [athlete, ...data.coachAthletes] }, created: true };
  }

  if (importType === "training_plans") {
    const date = String(value.date ?? formatLocalDateOnly(new Date()));
    const title = String(value.title ?? value.focus ?? "Importiertes Training");
    const time = String(value.time ?? "");
    const duplicate = data.plan.some((entry) =>
      entry.date === date &&
      (entry.time || entry.startTime || "") === time &&
      (entry.title || entry.trainingType).trim().toLowerCase() === title.trim().toLowerCase() &&
      entry.ownerUserId === user.userId,
    );
    if (duplicate) return { data, skipped: true };
    const entry: PlanEntry = {
      id: createId("plan-import"),
      ownerUserId: user.userId,
      athleteId: "",
      clubId: user.profile.club,
      assignedType: "self",
      assignedAthleteIds: [],
      assignedGroupIds: [],
      title,
      date,
      weekday: getWeekdayFromDate(date),
      time,
      startTime: time,
      endTime: "",
      durationMinutes: Number(value.durationMinutes ?? 60),
      area: inferTrainingArea(String(value.trainingType ?? value.focus ?? "")),
      trainingType: inferTrainingType(String(value.trainingType ?? value.focus ?? "")),
      boatClass: normalizeTrainingBoatClass(value.boatClass),
      goal: String(value.focus ?? ""),
      focus: String(value.focus ?? ""),
      description: String(value.description ?? ""),
      intensity: "mittel",
      note: "",
      notes: "",
      status: "planned",
      repeat: "none",
      repeatUntil: "",
      createdByUserId: user.userId,
      assignedAthleteId: "",
      assignedGroupId: "",
      feedbackNote: "",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    return { data: { ...data, plan: [entry, ...data.plan] }, created: true };
  }

  if (importType === "training_sessions") {
    const date = String(value.date ?? formatLocalDateOnly(new Date()));
    const focus = String(value.focus ?? "");
    const durationMinutes = Number(value.durationMinutes ?? 0);
    const normalizedFocus = focus.trim().toLowerCase();
    const identity = stableImportUuid(`training-session|${user.userId}|${date}|${durationMinutes}|${normalizedFocus}`);
    const duplicate = data.training.some((session) =>
      session.id === identity || (
        session.athleteId === user.userId &&
        session.date === date &&
        session.durationMinutes === durationMinutes &&
        session.focus.trim().toLowerCase() === normalizedFocus
      ),
    ) || data.journal.some((entry) =>
      entry.id === identity || entry.trainingId === identity || (
        entry.athleteId === user.userId &&
        entry.date === date &&
        entry.actualDurationMinutes === durationMinutes &&
        (entry.title ?? "").trim().toLowerCase() === normalizedFocus
      ),
    );
    if (duplicate) return { data, skipped: true };
    const session: TrainingSession = {
      id: identity,
      athleteId: user.userId,
      date,
      type: inferSessionType(String(value.trainingType ?? value.focus ?? "")),
      durationMinutes,
      rpe: 5,
      focus,
      note: String(value.description ?? ""),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const journalEntry: TrainingJournalEntry = {
      id: identity, athleteId: user.userId, trainingId: session.id, date,
      title: focus || "Importiertes Training", trainingType: session.type,
      boatClass: normalizeBoatClasses(value.boatClass)[0],
      completionStatus: "completed", actualDurationMinutes: session.durationMinutes,
      perceivedExertion: session.rpe, trainingRating: 7, feeling: 7, fatigue: 4,
      sleep: 7, motivation: 7, notes: session.note, createdAt: timestamp, updatedAt: timestamp,
    };
    return { data: { ...data, training: [session, ...data.training], journal: [journalEntry, ...data.journal] }, created: true };
  }

  if (importType === "competition_results") {
    const rawTime = Number(value.rawTime ?? 0);
    const penalty = Math.max(0, Number(value.penaltySeconds ?? 0));
    const date = String(value.date ?? formatLocalDateOnly(new Date()));
    const title = String(value.title ?? "Importiertes Ergebnis");
    const importedAthleteName = String(value.fullName ?? `${value.firstName ?? ""} ${value.lastName ?? ""}`).trim();
    const importedEmail = String(value.email ?? "").trim().toLowerCase();
    const ownName = `${user.profile.firstName ?? ""} ${user.profile.lastName ?? ""}`.trim().toLowerCase();
    const matchedAthlete = data.coachAthletes.find((item) => item.invitationStatus === "aktiv" && (
      (importedEmail && item.email.toLowerCase() === importedEmail)
      || (importedAthleteName && item.name.trim().toLowerCase() === importedAthleteName.toLowerCase())
    ));
    const athleteId = matchedAthlete?.id
      ?? (!importedAthleteName || importedAthleteName.toLowerCase() === ownName ? user.userId : "");
    if (!athleteId) return {
      data,
      skipped: true,
      error: { severity: "error", field: "fullName", message: `Zeile ${row.rowNumber}: Der Sportler ist keinem aktiven Paddlio-Profil zugeordnet.` },
    };
    const duplicate = data.competitions.some((competition) =>
      competition.athleteId === athleteId &&
      competition.date === date &&
      competition.run1TimeSeconds === rawTime &&
      competition.run1PenaltySeconds === penalty &&
      (competition.name || "").trim().toLowerCase() === title.trim().toLowerCase(),
    );
    if (duplicate) return { data, skipped: true };
    const run = Number(value.run ?? 1) === 2 ? 2 : 1;
    const competition: Competition = {
      id: stableImportUuid(`competition-result|${athleteId}|${date}|${title.toLowerCase()}|${String(value.boatClass ?? "K1").toLowerCase()}|${run}`),
      athleteId,
      // The profile contains a display name, not a cloud club UUID.
      // Persistence supplies the authenticated cloud profile's club reference.
      clubId: "",
      name: title,
      date,
      location: "",
      course: "",
      courseName: "",
      level: "general",
      boatClass: normalizeBoatClasses(value.boatClass)[0] ?? "K1",
      run1TimeSeconds: run === 1 ? rawTime : 0,
      run1PenaltySeconds: run === 1 ? penalty : 0,
      run1TotalSeconds: run === 1 ? rawTime + penalty : 0,
      run2TimeSeconds: run === 2 ? rawTime : 0,
      run2PenaltySeconds: run === 2 ? penalty : 0,
      run2TotalSeconds: run === 2 ? rawTime + penalty : 0,
      bestTotalSeconds: rawTime + penalty,
      rank: Number(value.rank ?? 0),
      gapToWinnerSeconds: 0,
      feeling: 3,
      note: String(value.description ?? ""),
      source: "file",
      sourceType: "file",
      createdBy: user.userId,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    return { data: { ...data, competitions: [competition, ...data.competitions] }, created: true };
  }

  if (importType === "materials") {
    const category = inferMaterialCategory(String(value.materialType ?? ""));
    const name = String(value.materialName ?? "Importiertes Material");
    const duplicate = data.material.some((item) =>
      item.athleteId === user.userId &&
      item.category === category &&
      item.name.trim().toLowerCase() === name.trim().toLowerCase(),
    );
    if (duplicate) return { data, skipped: true };
    return { data: { ...data, material: [{ id: createId("material-import"), athleteId: user.userId, category, name, weightKg: 0, lengthCm: 0, imageDataUrl: "", status: "pruefen", rating: 3, note: String(value.condition ?? ""), createdAt: timestamp, updatedAt: timestamp }, ...data.material] }, created: true };
  }

  if (importType === "groups") {
    const name = String(value.group ?? value.title ?? "").trim();
    const duplicate = data.coachGroups.some((group) => group.name.trim().toLowerCase() === name.toLowerCase());
    if (!name || duplicate) return { data, skipped: true };
    const id = crypto.randomUUID();
    const group: CoachGroup = {
      id, groupId: id, clubId: data.coachGroups[0]?.clubId || user.profile.club,
      coachUserId: user.userId, coachId: user.userId, name,
      description: String(value.description ?? ""), ageCategory: String(value.ageClass ?? "") as CoachGroup["ageCategory"],
      ageRange: "", boatClasses: normalizeBoatClasses(value.boatClass),
      trainingFocus: inferTrainingFocus(String(value.focus ?? value.trainingType ?? "")),
      color: "#00b4d8", status: "active", athleteIds: [], createdAt: timestamp, updatedAt: timestamp,
    };
    return { data: { ...data, coachGroups: [group, ...data.coachGroups] }, created: true };
  }

  return { data, skipped: true };
}

function stableImportUuid(value: string): string {
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  let third = 0x85ebca6b;
  let fourth = 0xc2b2ae35;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x27d4eb2d);
    third = Math.imul(third ^ code, 0x165667b1);
    fourth = Math.imul(fourth ^ code, 0x9e3779b1);
  }
  const hex = [first, second, third, fourth]
    .map((part) => (part >>> 0).toString(16).padStart(8, "0"))
    .join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function parseDateValue(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (match) {
    const [, day, month, year] = match;
    const fullYear = Number(year.length === 2 ? `20${year}` : year);
    return formatLocalDateOnly(new Date(fullYear, Number(month) - 1, Number(day)));
  }
  const numeric = Number(trimmed);
  if (!Number.isNaN(numeric) && numeric > 20000) {
    const excelEpoch = new Date(1899, 11, 30);
    excelEpoch.setDate(excelEpoch.getDate() + numeric);
    return formatLocalDateOnly(excelEpoch);
  }
  const parsed = parseLocalDateOnly(trimmed);
  return Number.isNaN(parsed.getTime()) ? trimmed : formatLocalDateOnly(parsed);
}

function parseDurationMinutes(value: string): number {
  const trimmed = value.replace(",", ".").trim();
  const time = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (time) return Number(time[1]) * 60 + Number(time[2]);
  return Math.round(Number(trimmed.replace(/[^\d.]/g, "")) || 0);
}

function parseTimeSeconds(value: string): number {
  const trimmed = value.replace(",", ".").trim();
  const parts = trimmed.split(":").map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(trimmed.replace(/[^\d.]/g, "")) || 0;
}

function parseInteger(value: string): number {
  return Math.round(Number(value.replace(",", ".").replace(/[^\d.-]/g, "")) || 0);
}

function normalizeBoatClass(value: string): BoatClass | "" {
  const upper = value.toUpperCase();
  if (upper.includes("C2")) return "C2";
  if (upper.includes("C1")) return "C1";
  if (upper.includes("K1")) return "K1";
  return "";
}

function normalizeBoatClasses(value: unknown): BoatClass[] {
  const normalized = normalizeBoatClass(String(value ?? ""));
  return normalized ? [normalized] : ["K1"];
}

function normalizeTrainingBoatClass(value: unknown): PlanEntry["boatClass"] {
  const text = String(value ?? "").toUpperCase();
  if (text.includes("K1") && text.includes("C1")) return "K1+C1";
  if (text.includes("C1")) return "C1";
  if (text.includes("K1")) return "K1";
  return "none";
}

function inferTrainingArea(value: string): TrainingArea {
  const normalized = value.toLowerCase();
  if (normalized.includes("kraft")) return "Krafttraining";
  if (normalized.includes("regeneration")) return "Regeneration";
  if (normalized.includes("wettkampf")) return "Wettkampf";
  if (normalized.includes("trainer")) return "Trainerarbeit";
  if (normalized.includes("ausdauer") || normalized.includes("ga")) return "Ausdauer";
  return "Wassertraining";
}

function inferTrainingType(value: string): TrainingPlanType {
  const normalized = value.toLowerCase();
  if (normalized.includes("ga2")) return "GA2";
  if (normalized.includes("ga1")) return "GA1";
  if (normalized.includes("kraft")) return "Kraftausdauer";
  if (normalized.includes("regeneration")) return "Regeneration";
  if (normalized.includes("wettkampf")) return "Wettkampfsimulation";
  return "K1 Technik";
}

function inferTrainingFocus(value: string): CoachGroup["trainingFocus"] {
  const normalized = value.toLowerCase();
  if (normalized.includes("technik")) return "Technik";
  if (normalized.includes("kraft")) return "Kraft";
  if (normalized.includes("ausdauer")) return "Ausdauer";
  if (normalized.includes("sprint")) return "Sprint";
  if (normalized.includes("wettkampf")) return "Wettkampf";
  return "Allgemein";
}

function inferSessionType(value: string): TrainingSession["type"] {
  const normalized = value.toLowerCase();
  if (normalized.includes("kraft")) return "Kraft";
  if (normalized.includes("ausdauer") || normalized.includes("ga")) return "Ausdauer";
  if (normalized.includes("regeneration")) return "Pause";
  return "Technik";
}

function inferMaterialCategory(value: string): MaterialCategory {
  const normalized = value.toLowerCase();
  if (normalized.includes("paddel")) return "Paddel";
  if (normalized.includes("zubeh")) return "Zubehör";
  return "Boot";
}

export { importTypeLabels };
