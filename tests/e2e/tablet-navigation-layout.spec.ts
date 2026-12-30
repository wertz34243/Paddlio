import { devices, expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";

const DEV = "https://nlllqsfdhfiwticrcrnp.supabase.co";
const safeReadRpcs = new Set(["paddlio_visible_contact_profiles_20261002", "list_registration_clubs", "paddlio_list_club_changes_501", "paddlio_list_join_requests_500"]);
const fixture = (role: "ADMIN" | "ATHLETE") => ({
  email: process.env[`PADDLIO_E2E_${role}_EMAIL`],
  password: process.env[`PADDLIO_E2E_${role}_PASSWORD`],
});
const hasFixture = (role: "ADMIN" | "ATHLETE") => {
  const account = fixture(role);
  return process.env.VITE_SUPABASE_URL === DEV && account.email?.startsWith("e2e-") && Boolean(account.password);
};

async function fixturePage(browser: Browser, baseURL: string, role: "ADMIN" | "ATHLETE", device: "iPad Pro 11" | "iPhone 13" | "Desktop Chrome"): Promise<{context: BrowserContext; page: Page; blockedWrites: string[]}> {
  const { defaultBrowserType, ...settings } = devices[device];
  const context = await browser.newContext({ ...settings, baseURL, serviceWorkers: "block" });
  const blockedWrites: string[] = [];
  if (device === "iPad Pro 11") await context.addInitScript(() => Object.defineProperty(navigator, "standalone", { configurable: true, value: true }));
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === new URL(baseURL).origin) {
      // Render the same integrations page without ever contacting Polar.
      if (url.pathname === "/api/polar/status") return route.fulfill({ status: 503, json: { error: "layout_fixture" } });
      if (!url.pathname.startsWith("/api/")) return route.continue();
    }
    if (url.origin === DEV) {
      if (["GET", "HEAD", "OPTIONS"].includes(request.method())) return route.continue();
      if (request.method() === "POST" && url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") return route.continue();
      if (request.method() === "POST" && url.pathname.includes("/rest/v1/rpc/") && safeReadRpcs.has(url.pathname.split("/").pop()!)) return route.continue();
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method())) blockedWrites.push(request.method() + " " + url.pathname);
    return route.abort("blockedbyclient");
  });
  await context.routeWebSocket("**/*/realtime/v1/**", (socket) => socket.close());
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  page.setDefaultNavigationTimeout(90_000);
  const account = fixture(role);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByLabel("E-Mail").fill(account.email!);
  await page.getByLabel("Passwort").fill(account.password!);
  await page.getByRole("button", { name: "Einloggen" }).click();
  await page.getByTestId("authenticated-app").waitFor();
  return { context, page, blockedWrites };
}

const tabletNav = (page: Page) => page.getByTestId("bottom-navigation");
async function dockMetrics(page: Page) {
  return tabletNav(page).evaluate((nav) => {
    const rect = nav.getBoundingClientRect();
    const buttons = Array.from(nav.querySelectorAll("button"));
    const bounds = buttons.map((button) => {
      const r = button.getBoundingClientRect();
      const label = button.lastElementChild!.getBoundingClientRect();
      return { top: r.top, width: r.width, height: r.height, labelFits: label.left >= r.left - 1 && label.right <= r.right + 1 };
    });
    return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height,
      viewportWidth: innerWidth, viewportHeight: innerHeight, scrollWidth: nav.scrollWidth, clientWidth: nav.clientWidth,
      paddingBottom: parseFloat(getComputedStyle(nav).paddingBottom),
      bg: getComputedStyle(nav).backgroundColor, bounds };
  });
}
async function assertTabletDock(page: Page, count: number, allFit: boolean) {
  await expect(page.getByTestId("authenticated-app")).toHaveClass(/app-shell-tablet/);
  const nav = tabletNav(page);
  await expect(nav).toBeVisible();
  await expect(page.getByTestId("app-sidebar")).not.toBeVisible();
  await expect(nav.locator("button")).toHaveCount(count);
  const metrics = await dockMetrics(page);
  expect(Math.abs(metrics.bottom - metrics.viewportHeight)).toBeLessThanOrEqual(1);
  expect(metrics.left).toBeGreaterThanOrEqual(-1);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewportWidth + 1);
  expect(metrics.height).toBeLessThan(115);
  expect(Math.max(...metrics.bounds.map(x => x.top)) - Math.min(...metrics.bounds.map(x => x.top))).toBeLessThanOrEqual(1);
  expect(metrics.bounds.every(x => x.width >= 44 && x.height >= 44 && x.labelFits)).toBeTruthy();
  if (allFit) expect(metrics.scrollWidth - metrics.clientWidth).toBeLessThanOrEqual(1);
  else expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth);
  return metrics;
}

test.describe("tablet bottom navigation", () => {
  test.setTimeout(300_000);
  test.beforeEach(({}, info) => {
    test.skip(info.project.name !== "edge" || !hasFixture("ADMIN") || !hasFixture("ATHLETE"), "Requires dedicated read-only DEV e2e fixtures.");
  });

  test("iPad Pro portrait and landscape retain a single complete strip and clear final content", async ({ browser, baseURL }, info) => {
    const { context, page, blockedWrites } = await fixturePage(browser, baseURL!, "ADMIN", "iPad Pro 11");
    try {
      await page.setViewportSize({ width: 834, height: 1194 });
      await assertTabletDock(page, 10, true);
      await tabletNav(page).getByTestId("nav-more").click();
      await page.getByRole("button", { name: "Integrationen öffnen", exact: true }).first().click();
      await expect(page.locator(".polar-view")).toBeVisible({ timeout: 90_000 });
      await expect(page.getByText(/Polar-Aktion konnte nicht abgeschlossen werden/)).toBeVisible();
      // Only a synthetic local status error; no connect, disconnect or sync.
      await expect(page.getByTestId("bottom-navigation").getByTestId("nav-more")).toHaveAttribute("aria-current", "page");
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(async () => page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const main = document.querySelector("#main")!.getBoundingClientRect();
        const nav = document.querySelector("[data-testid='bottom-navigation']")!.getBoundingClientRect();
        return nav.top - main.bottom;
      })).toBeGreaterThanOrEqual(0);
      await tabletNav(page).screenshot({ path: info.outputPath("ipad-portrait-dock.png") });

      await page.setViewportSize({ width: 1194, height: 834 });
      await assertTabletDock(page, 10, true);
      await tabletNav(page).getByTestId("nav-training").click();
      await expect(tabletNav(page).getByTestId("nav-training")).toHaveAttribute("aria-current", "page");
      await tabletNav(page).getByTestId("nav-more").click();
      await page.getByRole("button", { name: "Integrationen öffnen", exact: true }).first().click();
      await expect(page.locator(".polar-view")).toBeVisible({ timeout: 90_000 });
      await expect(page.getByText(/Polar-Aktion konnte nicht abgeschlossen werden/)).toBeVisible();
      await page.evaluate(() => {
        document.querySelector<HTMLElement>(".app-shell-tablet")!.style.setProperty("--tablet-dock-safe-bottom", "26px");
        window.scrollTo(0, document.documentElement.scrollHeight);
      });
      const landscape = await assertTabletDock(page, 10, true);
      expect(landscape.paddingBottom).toBeGreaterThanOrEqual(26);
      await expect.poll(async () => page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        return document.querySelector("[data-testid='bottom-navigation']")!.getBoundingClientRect().top - document.querySelector("#main")!.getBoundingClientRect().bottom;
      })).toBeGreaterThanOrEqual(0);
      await tabletNav(page).screenshot({ path: info.outputPath("ipad-landscape-dock.png") });
      // Theme fixture changes only the rendered DOM, never the stored user profile.
      await page.evaluate(() => document.querySelector<HTMLElement>(".app-shell-tablet")!.setAttribute("data-po-theme", "light"));
      const lightNav = await assertTabletDock(page, 10, true);
      expect(lightNav.bg).toBe("rgb(248, 250, 252)");
      await expect.poll(() => tabletNav(page).getByTestId("nav-dashboard").evaluate(el => getComputedStyle(el).color)).toBe("rgb(51, 65, 85)");
      await page.evaluate(() => document.querySelector<HTMLElement>(".app-shell-tablet")!.setAttribute("data-po-theme", "dark"));

      // Enlarged optional text at a narrower tablet uses a scroll strip, never a second row.
      await page.setViewportSize({ width: 768, height: 1024 });
      await page.evaluate(() => {
        document.documentElement.dataset.paddlioReadingSize = "extra";
        document.querySelector<HTMLElement>(".app-shell-tablet")!.style.removeProperty("--tablet-dock-safe-bottom");
      });
      await assertTabletDock(page, 10, false);
      await tabletNav(page).evaluate(el => { el.scrollLeft = el.scrollWidth; });
      const last = await tabletNav(page).getByTestId("nav-more").boundingBox();
      expect(last!.x + last!.width).toBeLessThanOrEqual(769);
      await tabletNav(page).getByTestId("nav-more").click();
      await expect(tabletNav(page).getByTestId("nav-more")).toHaveAttribute("aria-current", "page");
      expect(blockedWrites).toEqual([]);
    } finally { await context.close(); }
  });

  test("athlete tablet and existing five-item phone / desktop-sidebar patterns remain usable", async ({ browser, baseURL }) => {
    for (const [device, role] of [["iPad Pro 11", "ATHLETE"], ["iPhone 13", "ATHLETE"], ["Desktop Chrome", "ADMIN"]] as const) {
      const { context, page, blockedWrites } = await fixturePage(browser, baseURL!, role, device);
      try {
        if (device === "iPad Pro 11") {
          await page.setViewportSize({ width: 834, height: 1194 });
          await assertTabletDock(page, 9, true);
          await tabletNav(page).getByTestId("nav-plan").click();
          await expect(tabletNav(page).getByTestId("nav-plan")).toHaveAttribute("aria-current", "page");
        } else if (device === "iPhone 13") {
          await page.setViewportSize({ width: 393, height: 852 });
          await expect(page.getByTestId("authenticated-app")).toHaveClass(/app-shell-phone/);
          await expect(tabletNav(page).locator("button")).toHaveCount(5);
          await expect(tabletNav(page)).toBeVisible();
          expect(await tabletNav(page).locator("button").allTextContents()).toEqual(["Heute", "Kalender", "Training", "Team", "Mehr"]);
          expect((await tabletNav(page).boundingBox())!.height).toBeLessThanOrEqual(86);
        } else {
          await page.setViewportSize({ width: 1366, height: 900 });
          await expect(page.getByTestId("authenticated-app")).toHaveClass(/app-shell-desktop/);
          await expect(page.getByTestId("app-sidebar")).toBeVisible();
          await expect(tabletNav(page)).not.toBeVisible();
        }
        expect(blockedWrites).toEqual([]);
      } finally { await context.close(); }
    }
  });
});
