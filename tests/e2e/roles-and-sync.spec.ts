import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers/auth";
import { createClient } from "@supabase/supabase-js";

const coachEmail = process.env.PADDLIO_E2E_COACH_EMAIL;
const coachPassword = process.env.PADDLIO_E2E_COACH_PASSWORD;
const athleteEmail = process.env.PADDLIO_E2E_ATHLETE_EMAIL;
const athletePassword = process.env.PADDLIO_E2E_ATHLETE_PASSWORD;
const clubAdminEmail = process.env.PADDLIO_E2E_CLUBADMIN_EMAIL;
const clubAdminPassword = process.env.PADDLIO_E2E_CLUBADMIN_PASSWORD;
const adminEmail = process.env.PADDLIO_E2E_ADMIN_EMAIL;
const adminPassword = process.env.PADDLIO_E2E_ADMIN_PASSWORD;

const hasCoachAthleteCredentials = Boolean(coachEmail && coachPassword && athleteEmail && athletePassword);
const hasClubAdminCredentials = Boolean(clubAdminEmail && clubAdminPassword);
const hasAdminCredentials = Boolean(adminEmail && adminPassword);

async function openMore(page: Page) {
  const mobileButton = page.getByRole("button", { name: "Mehr-Bereich öffnen" });
  if (await mobileButton.isVisible().catch(() => false)) {
    await mobileButton.click();
    return;
  }

  await page.locator(".desktop-nav-item").filter({ hasText: "Mehr" }).click();
}

async function openMainPage(page: Page, label: "Training" | "Kalender") {
  await expect(page.getByTestId("authenticated-app")).toBeVisible({ timeout: 30_000 });
  const pageId = label === "Kalender" ? "plan" : "training";
  const target = label === "Kalender" ? "Kalender" : "Training";
  const stableNavButtons = page.getByTestId(`nav-${pageId}`);
  for (let index = 0; index < await stableNavButtons.count(); index += 1) {
    const button = stableNavButtons.nth(index);
    if (await button.isVisible().catch(() => false)) {
      await button.click();
      return;
    }
  }

  const mobileButton = page.getByRole("button", { name: new RegExp(`${target}(?:-Bereich)? .*ffnen|^${target}$`, "i") }).first();
  if (await mobileButton.isVisible().catch(() => false)) {
    await mobileButton.click();
    return;
  }

  await page.locator(".desktop-nav-item:visible").nth(label === "Kalender" ? 1 : 2).click();
}

async function openCalendarWorkspace(page: Page) {
  await openMainPage(page, "Kalender");
  await expect(page.locator(".master-calendar-workspace")).toBeVisible({ timeout: 20_000 });
}

async function ensureTemplatePanelVisible(page: Page) {
  await openCalendarWorkspace(page);
  if (await page.getByRole("region", { name: /Vorlagenbibliothek/i }).isVisible().catch(() => false)) {
    return;
  }

  const templatesButton = page.getByRole("button", { name: /^Vorlagen$/i }).first();
  await expect(templatesButton).toBeVisible({ timeout: 20_000 });
  await templatesButton.click();
  await expect(page.getByRole("region", { name: /Vorlagenbibliothek/i })).toBeVisible({ timeout: 20_000 });
}

function dateKeyWithOffset(dayOffset: number) {
  const now = new Date();
  now.setDate(now.getDate() + dayOffset);
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function uniqueTrainingDate(runId: number) {
  return dateKeyWithOffset(0);
}

function uniqueStartTime(runId: number) {
  const minuteOfDay = 5 * 60 + (runId % (17 * 60));
  const hour = Math.floor(minuteOfDay / 60);
  const minutes = minuteOfDay % 60;
  return `${`${hour}`.padStart(2, "0")}:${`${minutes}`.padStart(2, "0")}`;
}

async function createTrainingFromCalendarTemplate(page: Page, marker: string, runId: number, athleteId: string) {
  await ensureTemplatePanelVisible(page);
  const templatePanel = page.getByRole("region", { name: /Vorlagenbibliothek/i });
  const templateButton = templatePanel.getByRole("button", { name: /GA1 Grundlagenfahrt|GA2 Tempoausdauer|K1 Technik|Kraftausdauer Zirkel|Wettkampfsimulation/i }).first();
  await expect(templateButton).toBeVisible({ timeout: 20_000 });
  await templateButton.click();

  const quickEdit = page.getByRole("region", { name: /Training schnell/i }).or(page.getByRole("dialog", { name: /Training schnell/i })).first();
  await expect(quickEdit).toBeVisible({ timeout: 20_000 });
  const startTime = uniqueStartTime(runId);
  await quickEdit.getByLabel("Datum").fill(uniqueTrainingDate(runId));
  await quickEdit.getByLabel("Start").fill(startTime);
  await quickEdit.getByLabel("Dauer").fill("55");
  await quickEdit.getByLabel("Zuweisung").selectOption("athlete");
  await quickEdit.getByLabel("Ziel").selectOption(athleteId);
  await quickEdit.getByText("Weitere Details").click();
  await quickEdit.getByLabel("Individuelle Anpassung").fill(marker);
  await quickEdit.getByRole("button", { name: /Einf.*gen/i }).click();
  await expect(quickEdit).not.toBeVisible({ timeout: 20_000 });
  return startTime;
}

async function openTrainingDetailsByMarker(page: Page, marker: string, startTime?: string) {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await openCalendarWorkspace(page);
    const allCandidateButtons = page.locator(".master-training-block-main, .master-training-pill [role='button'], .master-agenda-row button");
    const candidateButtons = startTime ? allCandidateButtons.filter({ hasText: startTime }) : allCandidateButtons;
    const count = await candidateButtons.count();
    for (let index = 0; index < count; index += 1) {
      await candidateButtons.nth(index).click();
      const details = (startTime
        ? page.getByTestId("training-detail-panel").filter({ hasText: startTime }).last()
        : page.getByTestId("training-detail-panel").last());
      const detailsVisible = await details.isVisible().catch(() => false)
        || await details.waitFor({ state: "visible", timeout: 1_500 }).then(() => true).catch(() => false);
      const hasMarker = detailsVisible
        ? await expect(details.getByText(marker)).toBeVisible({ timeout: 1_500 }).then(() => true).catch(() => false)
        : false;
      if (detailsVisible && hasMarker) {
        return details;
      }
      const closeButton = details.getByRole("button", { name: /Details.*schlie/i }).first();
      if (await closeButton.isVisible().catch(() => false)) {
        await closeButton.click();
      }
    }

    await page.reload();
    await page.waitForTimeout(2_500);
  }

  await expect(page.getByText(marker)).toBeVisible({ timeout: 20_000 });
  return page.getByLabel("Training Details");
}

async function expectTrainingVisibleAfterSync(page: Page, marker: string) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.reload();
    await openCalendarWorkspace(page);
    if (await page.getByText(marker).first().isVisible().catch(() => false)) {
      return;
    }
    if (await openTrainingDetailsByMarker(page, marker).then(() => true).catch(() => false)) {
      return;
    }
    await page.waitForTimeout(2_500);
  }

  await expect(page.getByText(marker)).toBeVisible({ timeout: 20_000 });
}

async function expectFeedbackVisibleAfterSync(page: Page, marker: string, text: string, startTime?: string) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await page.reload();
    const details = await openTrainingDetailsByMarker(page, marker, startTime).catch(() => null);
    if (details) {
      await details.getByRole("button", { name: "Feedback", exact: true }).click({ timeout: 5_000 }).catch(() => undefined);
    }
    if (await page.getByText(text).first().isVisible().catch(() => false)) {
      return;
    }
    await page.waitForTimeout(3_000);
  }

  await expect(page.getByText(text)).toBeVisible({ timeout: 20_000 });
}

function coachAreaLocator(page: Page) {
  return page
    .getByRole("heading", { name: "Coach Hub" })
    .or(page.getByRole("button", { name: /Coach(?:-Ansicht|-Bereich)? .*ffnen/i }))
    .or(page.getByRole("button", { name: /Coach(?:-Ansicht|-Bereich)?/i }))
    .first();
}

function adminAreaLocator(page: Page) {
  return page
    .getByRole("heading", { name: "Admin Hub" })
    .or(page.getByRole("button", { name: /Admin(?:-Ansicht)? .*ffnen/i }))
    .or(page.getByRole("button", { name: /Admin(?:-Ansicht)?/i }))
    .first();
}

test.describe("role isolation", () => {
  test.skip(!hasCoachAthleteCredentials, "Set PADDLIO_E2E_COACH_* and PADDLIO_E2E_ATHLETE_* for authenticated role E2E.");

  test("athlete cannot see coach or admin hubs", async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await login(page, athleteEmail!, athletePassword!);
    await openMore(page);

    await expect(page.getByText("Admin Hub")).not.toBeVisible();
    await expect(page.getByText("Coach Hub")).not.toBeVisible();
    await context.close();
  });

  test("coach can use coach hub but not admin hub", async ({ page }) => {
    await login(page, coachEmail!, coachPassword!);
    await openMore(page);

    await expect(coachAreaLocator(page)).toBeVisible();
    await expect(adminAreaLocator(page)).not.toBeVisible();
  });
});

test.describe("club admin access", () => {
  test.skip(!hasClubAdminCredentials, "Set PADDLIO_E2E_CLUBADMIN_* for authenticated club admin E2E.");

  test("club admin can use coach-level hub without admin hub", async ({ page }) => {
    await login(page, clubAdminEmail!, clubAdminPassword!);
    await openMore(page);

    await expect(coachAreaLocator(page)).toBeVisible();
    await expect(adminAreaLocator(page)).not.toBeVisible();
  });
});

test.describe("two-device training and feedback flow", () => {
  test.skip(!hasCoachAthleteCredentials, "Set PADDLIO_E2E_COACH_* and PADDLIO_E2E_ATHLETE_* for authenticated sync E2E.");

  test("coach creates training, athlete sends feedback, coach sees feedback", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "edge", "Two-device sync uses coach desktop plus athlete phone and runs in the desktop project.");
    test.setTimeout(240_000);
    const coachContext = await browser.newContext();
    const athleteContext = await browser.newContext({
      hasTouch: true,
      isMobile: true,
      viewport: { width: 390, height: 844 },
    });
    const coachPage = await coachContext.newPage();
    const athletePage = await athleteContext.newPage();
    const runId = Date.now();
    const marker = `E2E Sync Training ${runId}`;
    const feedbackComment = `E2E Feedback ${runId}`;

    try {
    await login(coachPage, coachEmail!, coachPassword!);
    await login(athletePage, athleteEmail!, athletePassword!);

    await expect(coachPage.getByTestId("authenticated-app")).toBeVisible();
    await expect(athletePage.getByTestId("authenticated-app")).toBeVisible();

    // Display names are editable and may be changed by the profile persistence test.
    // Return only the account ID, never the session or its tokens.
    const athleteId = await athletePage.evaluate(() => {
      const session = JSON.parse(localStorage.getItem("sb-nlllqsfdhfiwticrcrnp-auth-token") || "null");
      return session?.user?.id as string | undefined;
    });
    expect(athleteId).toMatch(/^[0-9a-f-]{36}$/i);
    const trainingStartTime = await createTrainingFromCalendarTemplate(coachPage, marker, runId, athleteId!);
    await openTrainingDetailsByMarker(coachPage, marker, trainingStartTime);

    const athleteDetails = await openTrainingDetailsByMarker(athletePage, marker, trainingStartTime);
    await athleteDetails.getByRole("button", { name: "Feedback", exact: true }).click();
    await athleteDetails.getByRole("button", { name: /Feedback erfassen/i }).click();
    const feedbackSurface = athletePage.getByRole("dialog", { name: /Feedback schreiben/i })
      .or(athletePage.getByRole("region", { name: /Feedback schreiben/i }))
      .first();
    await expect(feedbackSurface).toBeVisible({ timeout: 20_000 });
    await feedbackSurface.getByLabel("Kurze Notiz").fill(feedbackComment);
    await feedbackSurface.getByRole("button", { name: "Speichern" }).click();
    await expect(feedbackSurface).not.toBeVisible({ timeout: 20_000 });
    const savedAthleteDetails = await openTrainingDetailsByMarker(athletePage, marker, trainingStartTime);
    await savedAthleteDetails.getByRole("button", { name: "Feedback" }).click();
    await expect(savedAthleteDetails.getByText(feedbackComment, { exact: true })).toHaveCount(1);
    await athletePage.reload();
    const reloadedAthleteDetails = await openTrainingDetailsByMarker(athletePage, marker, trainingStartTime);
    await reloadedAthleteDetails.getByRole("button", { name: "Feedback" }).click();
    await expect(reloadedAthleteDetails.getByText(feedbackComment, { exact: true })).toHaveCount(1);
    await athletePage.waitForTimeout(5_000);

    await expectFeedbackVisibleAfterSync(coachPage, marker, feedbackComment, trainingStartTime);

    const coachDetails = await openTrainingDetailsByMarker(coachPage, marker, trainingStartTime);
    await coachDetails.getByText("Aktionen").click();
    await coachDetails.getByRole("button", { name: /L.*schen/i }).last().click();
    await coachPage.reload();
    await openCalendarWorkspace(coachPage);
    await expect(coachPage.getByText(marker)).not.toBeVisible({ timeout: 20_000 });
    await athletePage.reload();
    await openCalendarWorkspace(athletePage);
    await expect(athletePage.getByText(marker)).not.toBeVisible({ timeout: 20_000 });

    } finally {
      // Clean up only this run's uniquely marked synthetic training, even on failure.
      try {
        if (process.env.VITE_SUPABASE_URL !== "https://nlllqsfdhfiwticrcrnp.supabase.co" || !coachEmail?.startsWith("e2e-")) {
          throw new Error("DEV fixture cleanup guard failed");
        }
        const client = createClient(process.env.VITE_SUPABASE_URL, process.env.VITE_SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
        const auth = await client.auth.signInWithPassword({ email: coachEmail, password: coachPassword! });
        if (auth.error || !auth.data.user) throw new Error("DEV fixture cleanup login failed");
        try {
          const rows = await client.from("training_plan_items").select("id").eq("owner_id", auth.data.user.id).like("notes", `%${marker}%`);
          if (rows.error) throw new Error("DEV fixture cleanup lookup failed");
          for (const row of rows.data ?? []) {
            const deleted = await client.from("training_plan_items").delete().eq("id", row.id).eq("owner_id", auth.data.user.id);
            if (deleted.error) throw new Error("DEV fixture cleanup failed");
          }
          const remaining = await client.from("training_plan_items").select("id").eq("owner_id", auth.data.user.id).like("notes", `%${marker}%`);
          if (remaining.error || remaining.data?.length) throw new Error("DEV fixture cleanup not confirmed");
        } finally { await client.auth.signOut({ scope: "local" }); }
      } finally {
        await coachContext.close();
        await athleteContext.close();
      }
    }
  });
});

test.describe("admin access", () => {
  test.skip(!hasAdminCredentials, "Set PADDLIO_E2E_ADMIN_* for authenticated admin E2E.");

  test("admin sees admin hub", async ({ page }) => {
    await login(page, adminEmail!, adminPassword!);
    await openMore(page);
    await expect(adminAreaLocator(page)).toBeVisible();
  });
});
