import { expect, test } from "@playwright/test";

for (const width of [320, 393, 402, 440, 874, 1024]) {
  test(`competition categories remain reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 600 ? 440 : 874 });
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.goto("/tests/responsive/competition.html");
    const tabs = page.getByRole("tablist", { name: "Wettkampf Kategorien" });
    await expect(tabs).toBeVisible();
    if (width <= 600) {
      // Also exercise the global scroll-hide state that otherwise disables tab input.
      await page.locator(".app-shell").evaluate(el => el.classList.add("scroll-chrome-hidden"));
      for (const tab of await tabs.getByRole("tab").all()) {
        const box = await tab.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width);
        expect(box!.height).toBeGreaterThanOrEqual(44);
        await tab.click();
        await expect(tab).toHaveAttribute("aria-selected", "true");
      }
      expect(await tabs.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      const label = page.locator(".competition-best-times-summary span").filter({ hasText: "Mannschaft Bestzeit" });
      // Each word must stay whole; a line break at the space is intentional.
      const wordLines = await label.evaluate(el => {
        return ["Mannschaft", "Bestzeit"].map(word => {
          const text = Array.from(el.childNodes).find(node => node.textContent?.includes(word))!;
          const start = text.textContent!.indexOf(word);
          const range = document.createRange(); range.setStart(text, start); range.setEnd(text, start + word.length);
          return range.getClientRects().length;
        });
      });
      expect(wordLines).toEqual([1, 1]);
    } else {
      const last = tabs.getByRole("tab").last();
      await last.click(); await expect(last).toHaveAttribute("aria-selected", "true");
    }
  });
}

test("competition tabs recover after scrolling and portrait-landscape rotation", async ({ page }) => {
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  await page.setViewportSize({ width: 402, height: 874 });
  await page.goto("/tests/responsive/competition.html");
  const shell = page.locator(".app-shell");
  const analysis = page.getByRole("tab", { name: "Ergebnisanalyse", exact: true });
  await analysis.click();
  await page.evaluate(() => window.scrollTo(0, 350));
  await expect(shell).toHaveClass(/scroll-chrome-hidden/);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(shell).toHaveClass(/scroll-chrome-visible/);
  await page.getByRole("tab", { name: "Saisonstatistik", exact: true }).click();
  await page.setViewportSize({ width: 874, height: 402 });
  await analysis.click();
  await page.setViewportSize({ width: 402, height: 874 });
  await expect(analysis).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Bestzeiten", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
