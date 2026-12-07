import { test, expect } from "@playwright/test";


test("Phase 7 director placement, transform modes and universal prop deletion", async ({ page }) => {
  test.setTimeout(90000);
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?test=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  expect(await page.evaluate(() => window.__filmSandboxDebug.directorMode)).toBe(false);
  expect(await page.evaluate(() => window.__filmSandboxDebug.controls.enabled)).toBe(false);

  await page.locator('[data-tab="director"]').click();
  await page.locator("#director-mode-toggle").click();
  expect(await page.evaluate(() => window.__filmSandboxDebug.directorMode)).toBe(true);
  expect(await page.evaluate(() => window.__filmSandboxDebug.controls.enabled)).toBe(true);

  await page.locator('[data-transform-mode="rotate"]').click();
  expect(await page.evaluate(() => window.__filmSandboxDebug.transformControls.getMode())).toBe("rotate");
  await page.locator('[data-transform-mode="scale"]').click();
  expect(await page.evaluate(() => window.__filmSandboxDebug.transformControls.getMode())).toBe("scale");
  await page.locator('[data-transform-mode="translate"]').click();

  await page.locator('[data-tab="world"]').click();
  await page.locator("#spawn-crate").click();
  expect(await page.evaluate(() => !!window.__filmSandboxDebug.placementPending)).toBe(true);
  await page.locator("#stage").click({ position: { x: 400, y: 280 } });
  await expect.poll(() => page.evaluate(() => !!window.__filmSandboxDebug.placementPending)).toBe(false);
  expect(await page.evaluate(() => window.__filmSandboxDebug.importedProps.length)).toBe(1);
  expect(await page.evaluate(() => window.__filmSandboxDebug.selectedSceneObject.visible)).toBe(true);
  await expect(page.locator("#delete-selected")).toBeEnabled();
  await page.locator("#delete-selected").click();
  await expect.poll(() => page.evaluate(() => window.__filmSandboxDebug.importedProps.length)).toBe(0);
  expect(pageErrors).toEqual([]);
});
