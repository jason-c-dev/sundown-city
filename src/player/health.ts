import { config } from '../config';
import type { EventBus } from '../core/events';

/**
 * Player vitals (specs/05): HP with optional armor absorbing half of the
 * damage, no regen. Reaching zero emits PLAYER_WASTED once; the game runs
 * the respawn flow and calls revive().
 */
export class PlayerHealth {
  hp: number = config.playerCombat.hp;
  armor = 0;
  private dead = false;

  constructor(private readonly bus: EventBus) {}

  get isDead(): boolean {
    return this.dead;
  }

  damage(amount: number): void {
    if (this.dead || amount <= 0) return;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, amount * 0.5);
      this.armor -= absorbed;
      amount -= absorbed;
    }
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp === 0) {
      this.dead = true;
      this.bus.emit('PLAYER_WASTED');
    }
  }

  /** Landing impact (specs/05): light damage above the threshold. */
  fallImpact(verticalSpeed: number): void {
    const over = verticalSpeed - config.playerCombat.fallDamageMinSpeed;
    if (over > 0) this.damage(over * config.playerCombat.fallDamagePerMs);
  }

  heal(amount: number): void {
    this.hp = Math.min(config.playerCombat.hp, this.hp + amount);
  }

  revive(): void {
    this.hp = config.playerCombat.hp;
    this.dead = false;
  }
}

/** Wallet with the busted/wasted penalty (specs/04). */
export class Wallet {
  money: number = config.playerCombat.startingMoney;

  constructor(private readonly bus: EventBus) {}

  add(amount: number): void {
    this.money += amount;
    this.bus.emit('MONEY_CHANGED', { delta: amount, total: this.money });
  }

  /** Returns true and deducts when affordable. */
  spend(amount: number): boolean {
    if (this.money < amount) return false;
    this.money -= amount;
    this.bus.emit('MONEY_CHANGED', { delta: -amount, total: this.money });
    return true;
  }

  /** 10% penalty on busted/wasted, rounded down. */
  applyPenalty(): number {
    const penalty = Math.floor(this.money * config.playerCombat.penaltyFraction);
    if (penalty > 0) {
      this.money -= penalty;
      this.bus.emit('MONEY_CHANGED', { delta: -penalty, total: this.money });
    }
    return penalty;
  }
}
