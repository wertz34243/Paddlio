import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { login } from "./helpers/auth";
import { ensureCalendarTraining } from "./helpers/calendar";

const coachEmail = process.env.PADDLIO_E2E_COACH_EMAIL;
const coachPassword = process.env.PADDLIO_E2E_COACH_PASSWORD;
const screenshotDir = join(process.cwd(), "docs", "ui", "paddlio-one", "desktop-training-workspace");

async function clickVisible(page: Page, testId: string) {
  const buttons = page.getByTestId(testId);
  await expect(buttons.first()).toBeAttached({ timeout: 20_000 });

  for (let index = 0; index < await buttons.count(); index += 1) {
    const button = buttons.nth(index);
    if (await button.isVisible().catch(() => false)) {
      await button.click();
      return;
    }
  }

  throw new Error(`No visible ${testId} button found`);
}

async function capture(page: Page, name: string) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    document.querySelector<HTMLElement>(".skip-link")?.style.setProperty("display", "none");
  });
  await page.screenshot({ path: join(screenshotDir, name), fullPage: true });
}

async function openTrainingTab(page: Page, name: string | RegExp) {
  if (!await page.locator(".training-segment-switcher").isVisible().catch(() => false)) {
    await clickVisible(page, "nav-training");
  }
  const tab = page.locator(".training-segment-switcher").getByRole("tab", { name });
  await expect(tab).toBeVisible({ timeout: 20_000 });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

async function openCalendar(page: Page) {
  await openTrainingTab(page, "Kalender");
  await expect(page.locator(".master-calendar-workspace")).toBeVisible({ timeout: 20_000 });
}

async function openTemplatesPanel(page: Page) {
  const panel = page.locator(".master-calendar-context .master-template-panel").first();
  if (await panel.isVisible().catch(() => false)) return;
  await page.locator(".master-calendar-toolbar").getByRole("button", { name: /^Vorlagen$/i }).click();
  await expect(panel).toBeVisible({ timeout: 20_000 });
}

async function expectDesktopWeekUsesViewport(page: Page) {
  const workspace = page.locator(".master-calendar-workspace.master-calendar-desktop");
  const grid = page.locator(".master-calendar-week-grid").first();
  const days = page.locator(".master-calendar-week-day");
  const controls = page.locator(".master-calendar-controls").first();

  await expect(days).toHaveCount(7);
  const layout = await page.evaluate(() => {
    const workspaceEl = document.querySelector<HTMLElement>(".master-calendar-workspace.master-calendar-desktop");
    const gridEl = document.querySelector<HTMLElement>(".master-calendar-week-grid");
    const dayEls = Array.from(document.querySelectorAll<HTMLElement>(".master-calendar-week-day"));
    const controlEls = Array.from(document.querySelectorAll<HTMLElement>(".master-calendar-controls label"));
    return {
      workspaceWidth: workspaceEl?.getBoundingClientRect().width ?? 0,
      gridWidth: gridEl?.getBoundingClientRect().width ?? 0,
      gridScrollWidth: gridEl?.scrollWidth ?? 0,
      dayWidths: dayEls.map((item) => item.getBoundingClientRect().width),
      controlLefts: controlEls.map((item) => item.getBoundingClientRect().left),
      controlTops: controlEls.map((item) => item.getBoundingClientRect().top),
    };
  });

  expect(layout.workspaceWidth).toBeGreaterThan(1000);
  expect(layout.gridWidth).toBeGreaterThan(1000);
  expect(layout.gridScrollWidth - layout.gridWidth).toBeLessThanOrEqual(2);
  expect(Math.min(...layout.dayWidths)).toBeGreaterThan(120);
  expect(new Set(layout.controlTops.map((top) => Math.round(top))).size).toBe(1);
  expect(layout.controlLefts[1] - layout.controlLefts[0]).toBeGreaterThan(300);
  expect(layout.controlLefts[2] - layout.controlLefts[1]).toBeGreaterThan(120);

  await expect(workspace).toBeVisible();
  await expect(grid).toBeVisible();
  await expect(controls).toBeVisible();
}

test.describe("desktop training workspace", () => {
  test.setTimeout(120_000);
  test.skip(!coachEmail || !coachPassword, "Development coach credentials are required for desktop screenshots.");

  test.beforeEach(() => {
    mkdirSync(screenshotDir, { recursive: true });
  });

  test("keeps calendar controls readable, collision-free and templates scrollable", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "edge", "Desktop calendar guards run only in the edge project.");
    await page.setViewportSize({ width: 1366, height: 768 });
    await login(page, coachEmail!, coachPassword!);
    await openCalendar(page);

    const toolbarLayout = await page.locator(".master-calendar-toolbar").evaluate((toolbar) => {
      const controls = [...toolbar.querySelectorAll<HTMLElement>("button, select")].filter((item) => {
        const style = getComputedStyle(item);
        return style.display !== "none" && style.visibility !== "hidden";
      });
      const rects = controls.map((item) => item.getBoundingClientRect());
      const overlaps: Array<[number, number]> = [];
      rects.forEach((left, leftIndex) => rects.slice(leftIndex + 1).forEach((right, offset) => {
        if (left.left < right.right - 1 && left.right > right.left + 1 && left.top < right.bottom - 1 && left.bottom > right.top + 1) {
          overlaps.push([leftIndex, leftIndex + offset + 1]);
        }
      }));
      return { overlaps, width: toolbar.scrollWidth - toolbar.clientWidth };
    });
    expect(toolbarLayout.overlaps).toEqual([]);
    expect(toolbarLayout.width).toBeLessThanOrEqual(1);

    const filters = page.locator(".master-calendar-controls select");
    await expect(filters).toHaveCount(2);
    for (let index = 0; index < await filters.count(); index += 1) {
      const colors = await filters.nth(index).evaluate((select) => {
        const style = getComputedStyle(select);
        return { background: style.backgroundColor, color: style.color };
      });
      expect(colors.background).not.toBe("rgba(0, 0, 0, 0)");
      expect(colors.color).not.toBe("rgb(255, 255, 255)");
    }

    await openTemplatesPanel(page);
    const scroller = page.locator(".master-template-picker-card");
    await expect(scroller).toBeVisible();
    const before = await scroller.evaluate((element) => ({ top: element.scrollTop, max: element.scrollHeight - element.clientHeight }));
    if (before.max > 1) {
      const box = await scroller.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await page.mouse.wheel(0, 500);
      await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(before.top);
    }
    await expect(page.locator(".master-template-card").last()).toBeAttached();
  });

  test("keeps long desktop workspaces scrollable with mouse and keyboard", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "edge", "Desktop scrolling runs only in the edge project.");
    await page.setViewportSize({ width: 1366, height: 768 });
    await login(page, coachEmail!, coachPassword!);
    await openTrainingTab(page, "Vorlagen");
    await expect(page.locator(".template-library-redesign-layout")).toBeVisible({ timeout: 20_000 });

    const scrollMetrics = async () => page.evaluate(() => {
      const scroller = document.scrollingElement;
      return {
        top: scroller?.scrollTop ?? 0,
        max: Math.max(0, (scroller?.scrollHeight ?? 0) - window.innerHeight),
      };
    });
    const pressUntilScrolled = async (key: string, baseline: number, direction: "up" | "down") => {
      await page.keyboard.press(key);
      const position = expect.poll(async () => (await scrollMetrics()).top, { timeout: 10_000 });
      if (direction === "down") await position.toBeGreaterThan(baseline);
      else await position.toBeLessThan(baseline);
      // Finish the browser's scroll animation before recording the next baseline.
      await page.evaluate(() => new Promise<void>((resolve, reject) => {
        let previous = -1, stableFrames = 0, frames = 0;
        const tick = () => {
          const current = document.scrollingElement?.scrollTop ?? 0;
          stableFrames = current === previous ? stableFrames + 1 : 0;
          previous = current;
          if (stableFrames >= 5) resolve();
          else if (++frames > 300) reject(new Error("Scroll animation did not settle"));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }));
    };

    await expect.poll(async () => (await scrollMetrics()).max).toBeGreaterThan(100);
    await page.evaluate(() => document.scrollingElement?.scrollTo({ top: 0 }));

    const contentBox = await page.locator(".page-content").boundingBox();
    expect(contentBox).not.toBeNull();
    await page.mouse.move(contentBox!.x + 12, contentBox!.y + Math.min(160, contentBox!.height / 2));
    await page.mouse.wheel(0, 500);
    await expect.poll(async () => (await scrollMetrics()).top).toBeGreaterThan(0);

    const afterWheel = (await scrollMetrics()).top;
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await pressUntilScrolled("ArrowDown", afterWheel, "down");

    await pressUntilScrolled("PageDown", afterWheel, "down");
    const afterPageDown = (await scrollMetrics()).top;

    await pressUntilScrolled("End", afterPageDown, "down");

    const afterEnd = (await scrollMetrics()).top;
    await pressUntilScrolled("PageUp", afterEnd, "up");

    const afterPageUp = (await scrollMetrics()).top;
    await pressUntilScrolled("Home", afterPageUp, "up");
  });

  test("captures desktop calendar interactions", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "edge", "Desktop screenshots run only in the edge project.");
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page, coachEmail!, coachPassword!);

    await openCalendar(page);
    await expectDesktopWeekUsesViewport(page);
    await capture(page, "01-calendar-1440.png");

    await page.setViewportSize({ width: 1920, height: 1080 });
    await expectDesktopWeekUsesViewport(page);
    await capture(page, "02-calendar-1920.png");

    await openTemplatesPanel(page);
    await capture(page, "03-calendar-template-panel.png");

    const firstTraining = await ensureCalendarTraining(page);
    await firstTraining.click();
    await expect(page.getByTestId("training-detail-panel")).toBeVisible({ timeout: 20_000 });
    await capture(page, "04-calendar-detail-inspector.png");

    await firstTraining.dblclick();
    await expect(page.getByRole("region", { name: /Training schnell/i }).or(page.getByRole("dialog", { name: /Training schnell/i })).first()).toBeVisible({ timeout: 20_000 });
    await capture(page, "05-calendar-quick-edit.png");

    await page.keyboard.press("Escape");
    await page.locator(".master-calendar-toolbar").getByRole("button", { name: "Auswählen" }).click();
    await firstTraining.click();
    const secondTraining = page.locator(".master-training-block-main").nth(1);
    if (await secondTraining.isVisible().catch(() => false)) {
      await secondTraining.click();
    }
    await expect(page.locator(".master-selection-bar")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".master-selection-bar").getByRole("button", { name: /Löschen/i })).toBeVisible();
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("löschen");
      await dialog.dismiss();
    });
    await page.locator(".master-selection-bar").getByRole("button", { name: /Löschen/i }).click();
    await capture(page, "06-calendar-multiselect.png");
    await page.keyboard.press("Escape");
    await firstTraining.click({ button: "right" });
    await expect(page.getByRole("menu", { name: "Training Kontextmenü" })).toBeVisible({ timeout: 20_000 });
    await capture(page, "07-calendar-context-menu.png");
    await page.keyboard.press("Escape");

    await page.locator(".master-segmented-control").getByRole("button", { name: "Monat" }).click();
    await capture(page, "08-calendar-month.png");
  });

  test("captures desktop builder, templates and journal", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "edge", "Desktop screenshots run only in the edge project.");
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page, coachEmail!, coachPassword!);

    await openTrainingTab(page, "Individuell");
    await expect(page.locator(".tablet-training-builder-shell")).toBeVisible({ timeout: 20_000 });
    await capture(page, "09-create-builder.png");
    await page.locator(".tablet-block-card").first().click();
    await page.locator(".tablet-timeline-card").first().click();
    await expect(page.locator(".tablet-builder-inspector").getByRole("spinbutton", { name: "Dauer" })).toBeVisible({ timeout: 20_000 });
    await capture(page, "10-create-builder-section.png");

    await openTrainingTab(page, "Vorlagen");
    await expect(page.locator(".template-library-redesign-layout")).toBeVisible({ timeout: 20_000 });
    await capture(page, "11-templates-library.png");
    const firstTemplate = page.locator(".template-library-tile").first();
    await firstTemplate.click();
    await expect(page.locator(".template-detail-panel")).toBeVisible({ timeout: 20_000 });
    await capture(page, "12-template-detail.png");
    await page.locator(".program-template-group").filter({ hasText: "Wochenvorlagen" }).first().scrollIntoViewIfNeeded();
    await capture(page, "13-week-templates.png");
    await page.locator(".program-template-group").filter({ hasText: "Saisonbausteine" }).first().scrollIntoViewIfNeeded();
    await capture(page, "14-season-templates.png");

    await openTrainingTab(page, "Journal");
    await expect(page.locator(".po-journal-list")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("Trainingstagebuch").first()).toBeVisible({ timeout: 20_000 });
    await capture(page, "15-journal.png");
    const journalEntry = page.locator(".po-journal-row").first();
    if (await journalEntry.isVisible().catch(() => false)) {
      await journalEntry.scrollIntoViewIfNeeded();
    }
    await capture(page, "16-journal-detail.png");
  });
});
