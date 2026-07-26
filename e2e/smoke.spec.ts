import { expect, test } from '@playwright/test';

/**
 * Smoke gate (CLAUDE.md): boots the game, waits for window.__WORLD_READY,
 * screenshots to /screenshots, and fails on any console error or pageerror.
 */
test('boots clean: world ready, renders, overlay works, zero console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/?seed=4242');
  await page.waitForFunction(() => window.__WORLD_READY === true, undefined, { timeout: 30_000 });

  // ?seed= must reach the RNG (determinism backbone for M3's identical-city gate).
  expect(await page.evaluate(() => window.__game?.seed)).toBe(4242);

  // Let the physics cube land and a few dozen frames pass before shooting.
  await page.waitForTimeout(1200);
  await page.screenshot({ path: 'screenshots/m0-boot.png' });

  await page.keyboard.press('F3');
  const overlay = page.locator('#debug-overlay');
  await expect(overlay).toBeVisible();
  await page.waitForTimeout(400); // one overlay repaint at 4 Hz
  await expect(overlay).toContainText('fps');
  await expect(overlay).toContainText('draw');
  await page.screenshot({ path: 'screenshots/m0-overlay.png' });

  const snapshot = await page.evaluate(() => ({
    fps: window.__game?.clock.fps ?? 0,
    drawCalls: window.__game?.stats.drawCalls ?? 0,
    bodies: window.__game?.stats.bodies ?? 0,
  }));
  expect(snapshot.fps).toBeGreaterThan(20); // lenient for headless; eyeball real fps manually
  expect(snapshot.drawCalls).toBeGreaterThan(0);
  expect(snapshot.bodies).toBeGreaterThanOrEqual(2);

  expect(errors).toEqual([]);
});
