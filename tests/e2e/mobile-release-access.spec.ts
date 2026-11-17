import { expect, test } from "@playwright/test";
import { login } from "./helpers/auth";

test("phone can reach competitions and explains limited spreadsheet access", async ({ page, context }, info) => {
  const email = process.env.PADDLIO_E2E_COACH_EMAIL;
  const password = process.env.PADDLIO_E2E_COACH_PASSWORD;
  test.skip(info.project.name !== "mobile-edge" || !email?.startsWith("e2e-") || !password,
    "Read-only browser check requires an existing e2e fixture; permanent dev accounts excluded.");
  await context.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
    if (url.hostname !== "nlllqsfdhfiwticrcrnp.supabase.co") return route.abort();
    if (request.method() === "POST" && ["/auth/v1/token", "/auth/v1/logout"].includes(url.pathname)) return route.continue();
    if (["GET", "HEAD", "OPTIONS"].includes(request.method()) && !url.pathname.includes("/rpc/")) return route.continue();
    return route.abort("blockedbyclient");
  });
  await page.setViewportSize({ width: 375, height: 667 });
  await login(page, email!, password!);
  const more = page.getByTestId("nav-more").filter({ visible: true }).first();
  await more.click();
  await page.getByRole("button", { name: "Wettkampf öffnen", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Wettkämpfe", exact: true })).toBeVisible();
  await more.click();
  await page.getByRole("button", { name: "Integrationen öffnen", exact: true }).first().click();
  await expect(page.getByText("Excel-Import auf größerem Bildschirm", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sync-Status öffnen", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
