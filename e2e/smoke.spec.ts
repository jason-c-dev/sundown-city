import { expect, test } from '@playwright/test';

/**
 * Smoke gate (CLAUDE.md): boots the game, waits for window.__WORLD_READY,
 * screenshots to /screenshots, and fails on any console error or pageerror.
 * Also drives the player briefly so the input -> controller -> physics chain
 * stays verified end to end.
 */
test('boots clean: world ready, renders, player moves, overlay works, zero console errors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));

  await page.goto('/?seed=4242');
  await page.waitForFunction(() => window.__WORLD_READY === true, undefined, { timeout: 30_000 });

  // ?seed= must reach the RNG (determinism backbone for M3's identical-city gate).
  expect(await page.evaluate(() => window.__game?.seed)).toBe(4242);

  // Let the player settle onto the slab, then walk forward for ~0.7 s.
  await page.waitForTimeout(800);
  const before = await page.evaluate(() => {
    const p = window.__game!.player.currPos;
    return { x: p.x, z: p.z };
  });
  await page.keyboard.down('w');
  await page.waitForTimeout(400);
  // Mid-walk: the gallery shot should show the walk cycle, not a statue.
  await page.screenshot({ path: 'screenshots/smoke-walk.png' });
  await page.waitForTimeout(300);
  await page.keyboard.up('w');
  const after = await page.evaluate(() => {
    const p = window.__game!.player.currPos;
    return { x: p.x, z: p.z };
  });
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  expect(moved).toBeGreaterThan(0.8);

  // --- M2: walk to the parked sedan, enter, drive, hood cam, exit. ---
  // The walk above headed -Z; the car parks at (1.2, -, -5). Close the gap.
  await page.keyboard.down('w');
  await page.waitForTimeout(600);
  await page.keyboard.up('w');
  await page.keyboard.press('e');
  await page.waitForTimeout(200);
  const entered = await page.evaluate(() => window.__game!.driving.isDriving);
  expect(entered).toBe(true);

  await page.keyboard.down('w');
  await page.waitForTimeout(1200);
  const speed = await page.evaluate(() => window.__game!.driving.drivingCar?.speed ?? 0);
  expect(speed).toBeGreaterThan(4);
  await page.screenshot({ path: 'screenshots/smoke-driving.png' });
  await page.keyboard.up('w');

  await page.keyboard.press('c'); // hood cam
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'screenshots/smoke-hoodcam.png' });
  await page.keyboard.press('c');

  // Roll off the speed, then exit cleanly.
  await page.keyboard.down('s');
  await page.waitForTimeout(900);
  await page.keyboard.up('s');
  await page.keyboard.press('e');
  await page.waitForTimeout(300);
  const exited = await page.evaluate(() => !window.__game!.driving.isDriving);
  expect(exited).toBe(true);

  await page.screenshot({ path: 'screenshots/smoke-boot.png' });

  await page.keyboard.press('F3');
  const overlay = page.locator('#debug-overlay');
  await expect(overlay).toBeVisible();
  await page.waitForTimeout(400); // one overlay repaint at 4 Hz
  await expect(overlay).toContainText('fps');
  await expect(overlay).toContainText('draw');
  await page.screenshot({ path: 'screenshots/smoke-overlay.png' });

  const snapshot = await page.evaluate(() => ({
    fps: window.__game?.clock.fps ?? 0,
    drawCalls: window.__game?.stats.drawCalls ?? 0,
    triangles: window.__game?.stats.triangles ?? 0,
    bodies: window.__game?.stats.bodies ?? 0,
    queue: window.__game?.stats.chunkQueue ?? 0,
    genHash: window.__game?.city?.data.genHash ?? 0,
  }));
  expect(snapshot.fps).toBeGreaterThan(8); // headless is software-rendered; budgets are the perf gate
  expect(snapshot.drawCalls).toBeGreaterThan(0);
  // specs/01 budget table, enforced on every push.
  expect(snapshot.drawCalls).toBeLessThan(300);
  expect(snapshot.triangles).toBeLessThan(1_500_000);
  expect(snapshot.bodies).toBeLessThanOrEqual(150);
  expect(snapshot.queue).toBe(0); // initial radius fully streamed
  expect(snapshot.genHash).not.toBe(0); // city generated and hashed

  expect(errors).toEqual([]);
});
