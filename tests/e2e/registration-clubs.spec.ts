import { expect, test } from "@playwright/test";

test("registration never reuses cached clubs after empty or failed responses", async ({ page, context }) => {
  let mode: "ok" | "empty" | "error" = "ok";
  const unexpected: string[] = [];
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
    if (url.hostname === "nlllqsfdhfiwticrcrnp.supabase.co" && url.pathname === "/rest/v1/rpc/list_registration_clubs") {
      return route.fulfill({ status: mode === "error" ? 401 : 200, contentType: "application/json",
        body: JSON.stringify(mode === "error" ? { code: "42501" } : mode === "empty" ? [] : [{ id: "11111111-1111-4111-8111-111111111111", name: "Current Club" }]) });
    }
    unexpected.push(url.pathname);
    return route.abort();
  });
  await page.addInitScript(() => localStorage.setItem("paddlio_clubs", JSON.stringify([
    { clubId: "old", name: "Stale Club", status: "active" },
  ])));
  await page.goto("/");
  await page.getByRole("button", { name: "Konto erstellen", exact: true }).click();
  await expect(page.locator('select[name="clubId"] option')).toHaveText(["Bitte wählen", "Current Club"]);
  await expect(page.getByText("Stale Club", { exact: true })).toHaveCount(0);
  for (const next of ["empty", "error"] as const) {
    await page.getByRole("button", { name: "Login", exact: true }).click();
    mode = next;
    await page.getByRole("button", { name: "Konto erstellen", exact: true }).click();
    await expect(page.locator('select[name="clubId"]')).toBeDisabled();
    await expect(page.getByText(next === "empty" ? /Keine Vereine verfügbar/ : /Die Vereinsliste konnte nicht geladen werden/)).toBeVisible();
    await expect(page.locator('select[name="clubId"] option')).toHaveCount(1);
  }
  expect(unexpected).toEqual([]);
});
