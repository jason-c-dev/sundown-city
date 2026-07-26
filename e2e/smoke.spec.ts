import { expect, test } from '@playwright/test';

/**
 * Smoke gate (CLAUDE.md): boots the game, waits for window.__WORLD_READY,
 * screenshots to /screenshots, and fails on any console error or pageerror.
 * Also drives the player so the input -> controller -> physics chain stays
 * verified end to end.
 *
 * PERMANENT (v1.0.1): the title screen is dismissed by MOUSE CLICK and W is
 * held ~2 s with a position-delta assertion. v1 shipped unplayable for mouse
 * users because menus were keyboard-only and the gate only ever pressed
 * Enter. Menus must stay operable by both modalities; do not weaken either.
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

  // The title screen holds the world frozen until New Game (specs/07).
  // Dismiss it the way a player does: clicking the button.
  await expect(page.locator('text=Sundown City').first()).toBeVisible();
  await page.locator('text=New Game').first().click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__game?.menus.screen)).toBe('none');

  // ?seed= must reach the RNG (determinism backbone for M3's identical-city gate).
  expect(await page.evaluate(() => window.__game?.seed)).toBe(4242);

  // Let the player settle onto the slab, then hold W for ~2 s. A build
  // where the player cannot move is a failed gate regardless of what
  // renders — this assertion is permanent.
  await page.waitForTimeout(800);
  const before = await page.evaluate(() => {
    const p = window.__game!.player.currPos;
    return { x: p.x, z: p.z };
  });
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  // Mid-walk: the gallery shot should show the walk cycle, not a statue.
  await page.screenshot({ path: 'screenshots/smoke-walk.png' });
  await page.waitForTimeout(1300);
  await page.keyboard.up('w');
  const after = await page.evaluate(() => {
    const p = window.__game!.player.currPos;
    return { x: p.x, z: p.z };
  });
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  expect(moved).toBeGreaterThan(0.8);

  // Esc/pause round-trip in both modalities: keyboard resume, then mouse
  // resume. Both menus must stay operable by mouse (see header). Park the
  // cursor first: hover follows the mouse, and a menu row rendering under
  // a stationary cursor would steal the selection from Resume.
  await page.mouse.move(5, 5);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__game!.menus.screen)).toBe('pause');
  await page.keyboard.press('Enter'); // Resume is the first row
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__game!.menus.screen)).toBe('none');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.locator('text=Resume').first().click();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__game!.menus.screen)).toBe('none');

  // --- M2: reach the parked sedan, enter, drive, hood cam, exit. ---
  // Walk to the car's door rather than guessing a heading: the world is
  // real now and the spawn faces the garage, not the street.
  await page.evaluate(() => {
    const car = window.__game!.cars[0]!;
    window.__game!.player.teleport(car.currPos.x + 2.4, 3, car.currPos.z);
  });
  await page.waitForTimeout(500);
  await page.keyboard.press('e');
  await page.waitForTimeout(250);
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

  // --- M6: the campaign is loaded, gated, and startable. ---
  const campaign = await page.evaluate(() => {
    const c = window.__game!.campaign!;
    return {
      missions: c.manager.missions.length,
      available: c.manager.available().map((m) => m.id),
      active: c.manager.active,
    };
  });
  expect(campaign.missions).toBe(6);
  expect(campaign.available).toEqual(['m01']); // prereq gating live
  expect(campaign.active).toBe(false);

  // Save/load round-trips through localStorage.
  const saveOk = await page.evaluate(() => {
    const c = window.__game!.campaign!;
    const heat = window.__game!.heatDirector!;
    heat.wallet.money = 777;
    c.manager.flags['m01'] = 'done';
    const wrote = c.save();
    heat.wallet.money = 0;
    delete c.manager.flags['m01'];
    const read = c.load();
    return { wrote, read, money: heat.wallet.money, flag: c.manager.flags['m01'] };
  });
  expect(saveOk.wrote).toBe(true);
  expect(saveOk.read).toBe(true);
  expect(saveOk.money).toBe(777);
  expect(saveOk.flag).toBe('done');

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
