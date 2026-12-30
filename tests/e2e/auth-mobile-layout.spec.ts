import { expect, test, type Page } from "@playwright/test";

const longClub = "Kanusportgemeinschaft Wasserfreunde besonders langer Vereinsname mit mehreren Ortsnamen und Zusatzbezeichnungen e.V.";

async function expectAuthWithinViewport(page: Page) {
  const box = await page.locator(".auth-card").evaluate((card) => {
    const bounds = card.getBoundingClientRect();
    const outside = Array.from(card.querySelectorAll("img, .auth-tabs, button, input, select, summary, .auth-form, .auth-brand, label"))
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => ({ name: element.getAttribute("name") ?? element.className ?? element.tagName, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.left < bounds.left - 1 || box.right > bounds.right + 1)
      .map(({ name, box }) => ({ name, left: box.left, right: box.right }));
    return { left: bounds.left, right: bounds.right, width: bounds.width, viewport: window.innerWidth, outside };
  });
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(box.viewport + 1);
  expect(box.width).toBeLessThanOrEqual(440);
  expect(box.outside).toEqual([]);
  expect(Math.abs(box.left - (box.viewport - box.right))).toBeLessThanOrEqual(2);
}

for (const width of [320, 375, 393, 430, 820, 1366]) {
  test(`auth layout contains both modes at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 844 });
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
      if (url.pathname === "/rest/v1/rpc/list_registration_clubs") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([{ id: "11111111-1111-4111-8111-111111111111", name: longClub }]) });
      }
      return route.abort();
    });
    await page.goto("/");
    await expect(page.locator(".auth-card")).toBeVisible();
    await expectAuthWithinViewport(page);
    await page.getByRole("button", { name: "Passwort vergessen" }).click();
    await expectAuthWithinViewport(page);

    await page.locator(".auth-tabs").getByRole("button", { name: "Konto erstellen" }).click();
    const select = page.locator('select[name="clubId"]');
    // Wait for the real registration service to settle. Reproduce the native
    // select intrinsic size even on a local build with no configured cloud.
    await expect(page.getByText("Vereine werden geladen.")).toHaveCount(0);
    await select.evaluate((element, label) => {
      const native = element as HTMLSelectElement;
      if (!Array.from(native.options).some((option) => option.text === label)) {
        native.add(new Option(label, "layout-fixture"));
      }
    }, longClub);
    await expectAuthWithinViewport(page);
    await page.locator(".auth-legal-info summary").click();
    await expectAuthWithinViewport(page);
    await page.locator(".auth-tabs").getByRole("button", { name: "Login" }).click();
    await expectAuthWithinViewport(page);
    // Layout only: never submit login, registration or reset forms.
  });
}
