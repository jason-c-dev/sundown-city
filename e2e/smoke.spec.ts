import { expect, test, type Page } from '@playwright/test';
import { config } from '../src/config';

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
 *
 * PERMANENT (v1.0.2): BOTH the bare URL (default seed) and ?seed=4242 boot,
 * and each asserts movement >0.8 m AND camera-to-player distance >2 m. The
 * spawn point is fixed but the city is seeded: on ~a third of seeds —
 * the default 1977 included — a building baked its collider over the spawn,
 * embedding the player (movement 0.00 m, camera boom clamped to 0.67 m,
 * inside the character). The 4242-only pin was exactly why the gate stayed
 * green. Do not drop either URL or either assertion.
 */

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(String(err)));
  return errors;
}

/**
 * Dismiss the title the way a player does (mouse click), then prove the
 * spawn is playable: W-held movement and an unclamped camera boom.
 */
async function bootWalkAndProveSpawn(
  page: Page,
  url: string,
  expectedSeed: number,
  midWalkShot: string,
): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(() => window.__WORLD_READY === true, undefined, { timeout: 30_000 });

  // The title screen holds the world frozen until New Game (specs/07).
  // "Sundown City" appears in BOTH the boot splash and the menu title; the
  // splash fades out after world-ready, so asserting on it races the fade
  // (passed locally inside the 650 ms window, failed on slower CI runners).
  // Assert the menu by its unique row instead.
  expect(await page.evaluate(() => window.__game?.menus.screen)).toBe('title');
  await expect(page.locator('text=New Game').first()).toBeVisible();
  await page.locator('text=New Game').first().click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__game?.menus.screen)).toBe('none');

  // ?seed= must reach the RNG (determinism backbone for M3's identical-city
  // gate) — and the bare URL must land on the config default.
  expect(await page.evaluate(() => window.__game?.seed)).toBe(expectedSeed);

  // Let the player settle onto the ground, then hold W for ~2 s. A build
  // where the player cannot move is a failed gate regardless of what
  // renders — this assertion is permanent.
  await page.waitForTimeout(800);
  const before = await page.evaluate(() => {
    const p = window.__game!.player.currPos;
    return { x: p.x, z: p.z };
  });
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  // Mid-walk: gallery shots should show the walk cycle, not a statue.
  await page.screenshot({ path: midWalkShot });
  // Poll for displacement instead of racing a fixed window: slow software-
  // rendered CI runners step the sim below wall-clock rate, so a fixed wait
  // under-delivers distance and flakes the gate (v1.0.3).
  await page.waitForFunction(
    ({ x, z }) => {
      const p = window.__game!.player.currPos;
      return Math.hypot(p.x - x, p.z - z) > 0.8;
    },
    before,
    { timeout: 10_000 },
  );
  await page.keyboard.up('w');
  const after = await page.evaluate(() => {
    const p = window.__game!.player.currPos;
    return { x: p.x, z: p.z };
  });
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  expect(moved).toBeGreaterThan(0.8);

  // The camera boom must sit clear of the player. Embedded-spawn signature:
  // the boom cast hits the same collider the player is wedged in and clamps
  // inside the character model (~0.67 m). Permanent (v1.0.2).
  const camDist = await page.evaluate(() => {
    const g = window.__game!;
    const c = g.camera.position;
    const p = g.player.currPos;
    return Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z);
  });
  expect(camDist).toBeGreaterThan(2);
}

test('default seed (bare URL): spawn is clear — player moves, camera unclamped', async ({
  page,
}) => {
  const errors = collectErrors(page);
  await bootWalkAndProveSpawn(page, '/', config.world.seedDefault, 'screenshots/smoke-default-spawn.png');
  expect(errors).toEqual([]);
});

test('boots clean: world ready, renders, player moves, overlay works, zero console errors', async ({
  page,
}) => {
  const errors = collectErrors(page);

  await bootWalkAndProveSpawn(page, '/?seed=4242', 4242, 'screenshots/smoke-walk.png');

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
  // Poll for speed rather than fixed-wait (v1.0.3): slow CI runners
  // under-accelerate inside a wall-clock window (3.84 m/s at 1.2 s on
  // SwiftShader vs >4 locally). The gate is "the car CAN reach 4 m/s".
  await page.waitForFunction(
    () => (window.__game!.driving.drivingCar?.speed ?? 0) > 4,
    undefined,
    { timeout: 10_000 },
  );
  await page.screenshot({ path: 'screenshots/smoke-driving.png' });
  await page.keyboard.up('w');

  await page.keyboard.press('c'); // hood cam
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'screenshots/smoke-hoodcam.png' });
  await page.keyboard.press('c');

  // Roll off the speed, then exit cleanly. Poll to near-stopped (v1.0.3):
  // a fixed brake window can leave a slow runner's car still rolling, and
  // a moving car can legitimately refuse the exit.
  await page.keyboard.down('s');
  await page.waitForFunction(
    () => Math.abs(window.__game!.driving.drivingCar?.speed ?? 0) < 0.5,
    undefined,
    { timeout: 10_000 },
  );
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
  // fps floor asserts only "the sim is alive and producing frames" — the 8
  // that held on a Mac mini's SwiftShader was 6 on GitHub's 2-core runner.
  // Per DECISIONS (M3): headless fps is not the perf signal; the budget
  // table below is the enforced perf gate.
  expect(snapshot.fps).toBeGreaterThan(2);
  expect(snapshot.drawCalls).toBeGreaterThan(0);
  // specs/01 budget table, enforced on every push.
  expect(snapshot.drawCalls).toBeLessThan(300);
  expect(snapshot.triangles).toBeLessThan(1_500_000);
  expect(snapshot.bodies).toBeLessThanOrEqual(150);
  expect(snapshot.queue).toBe(0); // initial radius fully streamed
  expect(snapshot.genHash).not.toBe(0); // city generated and hashed
  expect(errors).toEqual([]);
});
