import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/core/events';
import { HeatSystem, resolveHeatParam } from '../src/npc/heat';
import { PlayerHealth, Wallet } from '../src/player/health';
import { config } from '../src/config';

const pos = { x: 0, y: 0, z: 0 };

describe('heat system', () => {
  it('scores witnessed crimes and derives stars from thresholds', () => {
    const bus = new EventBus();
    const heat = new HeatSystem(bus);
    const changes: number[] = [];
    bus.on('HEAT_CHANGED', (e) => changes.push(e.stars));

    heat.report('bump_ped', pos, true); // 5
    expect(heat.stars).toBe(0);
    heat.report('ko_ped', pos, true); // 20 -> 1 star
    expect(heat.stars).toBe(1);
    heat.report('carjack', pos, true); // 40
    heat.report('carjack', pos, true); // 60 -> 2
    expect(heat.stars).toBe(2);
    heat.report('cop_down', pos, true); // 120 -> 3
    expect(heat.stars).toBe(3);
    expect(changes).toEqual([1, 2, 3]);
  });

  it('unwitnessed crimes score nothing (the impound rule)', () => {
    const bus = new EventBus();
    const heat = new HeatSystem(bus);
    const emitted = vi.fn();
    bus.on('CRIME_COMMITTED', emitted);
    heat.report('carjack', pos, false);
    expect(heat.points).toBe(0);
    expect(emitted).not.toHaveBeenCalled();
  });

  it('stars cap at maxStars for M5', () => {
    const bus = new EventBus();
    const heat = new HeatSystem(bus);
    for (let i = 0; i < 12; i++) heat.report('cop_down', pos, true);
    expect(heat.stars).toBe(config.heat.maxStars);
  });

  it('decays after the no-sight delay, and only then', () => {
    const bus = new EventBus();
    const heat = new HeatSystem(bus);
    heat.report('ko_ped', pos, true);
    heat.report('ko_ped', pos, true); // 30 points, 1 star

    // Cop watching: no decay.
    for (let i = 0; i < 60 * 8; i++) heat.update(1 / 60, true);
    expect(heat.points).toBe(30);
    expect(heat.decaying).toBe(false);

    // Sight lost: decay starts after the delay.
    for (let i = 0; i < 60 * config.heat.decayDelaySeconds - 5; i++) heat.update(1 / 60, false);
    expect(heat.decaying).toBe(false);
    for (let i = 0; i < 60 * 3; i++) heat.update(1 / 60, false);
    expect(heat.decaying).toBe(true);
    expect(heat.points).toBeLessThan(30);
    for (let i = 0; i < 60 * 10; i++) heat.update(1 / 60, false);
    expect(heat.points).toBe(0);
    expect(heat.stars).toBe(0);
  });

  it('a glimpse resets the decay delay', () => {
    const bus = new EventBus();
    const heat = new HeatSystem(bus);
    heat.report('carjack', pos, true);
    for (let i = 0; i < 60 * 5; i++) heat.update(1 / 60, false);
    heat.update(1 / 60, true); // spotted!
    for (let i = 0; i < 60 * 5; i++) heat.update(1 / 60, false);
    expect(heat.decaying).toBe(false); // 5s < 6s again
    expect(heat.points).toBe(20);
  });

  it('setStars pins points to thresholds; ?heat=N parses', () => {
    const bus = new EventBus();
    const heat = new HeatSystem(bus);
    heat.setStars(3);
    expect(heat.stars).toBe(3);
    expect(heat.points).toBe(config.heat.starThresholds[2]);
    heat.setStars(0);
    expect(heat.stars).toBe(0);
    expect(resolveHeatParam('?heat=3')).toBe(3);
    expect(resolveHeatParam('?heat=9')).toBe(5);
    expect(resolveHeatParam('?x=1')).toBeNull();
  });
});

describe('health and wallet', () => {
  it('armor absorbs half until depleted; zero hp emits PLAYER_WASTED once', () => {
    const bus = new EventBus();
    const wasted = vi.fn();
    bus.on('PLAYER_WASTED', wasted);
    const health = new PlayerHealth(bus);
    health.armor = 20;
    health.damage(30); // armor takes 15, hp takes 15
    expect(health.armor).toBe(5);
    expect(health.hp).toBe(85);
    health.damage(200);
    expect(health.hp).toBe(0);
    health.damage(50); // already dead — no double event
    expect(wasted).toHaveBeenCalledTimes(1);
    health.revive();
    expect(health.hp).toBe(config.playerCombat.hp);
    expect(health.isDead).toBe(false);
  });

  it('fall damage applies only above the threshold', () => {
    const bus = new EventBus();
    const health = new PlayerHealth(bus);
    health.fallImpact(5);
    expect(health.hp).toBe(config.playerCombat.hp);
    health.fallImpact(10);
    expect(health.hp).toBeLessThan(config.playerCombat.hp);
  });

  it('wallet spends only what it has and takes the 10% penalty', () => {
    const bus = new EventBus();
    const wallet = new Wallet(bus);
    wallet.money = 100;
    expect(wallet.spend(60)).toBe(true);
    expect(wallet.spend(60)).toBe(false);
    expect(wallet.money).toBe(40);
    const penalty = wallet.applyPenalty();
    expect(penalty).toBe(4);
    expect(wallet.money).toBe(36);
  });
});
