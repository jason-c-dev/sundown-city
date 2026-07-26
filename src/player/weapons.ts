import * as THREE from 'three';
import { config } from '../config';

/**
 * Fists + pistol (specs/05). LMB fires the pistol when owned with ammo,
 * otherwise punches. Hitscan is a camera ray with soft aim assist; targets
 * are supplied by the game (peds, cops, cars) as simple capsule points.
 * Tracer + muzzle flash give feedback; SHOT_FIRED fans out via the caller.
 */
export interface HitTarget {
  x: number;
  y: number;
  z: number;
  radius: number;
  kind: 'ped' | 'cop' | 'car';
  ref: unknown;
}

export interface AttackResult {
  type: 'punch' | 'shot' | 'none';
  target: HitTarget | null;
  damage: number;
}

const DEG = Math.PI / 180;

export class WeaponSystem {
  pistolOwned = false;
  ammo = 0;
  magazine = 0;
  aiming = false;
  /** Occlusion check the game wires in: false = a wall blocks the shot. */
  canHit: ((from: THREE.Vector3, target: HitTarget) => boolean) | null = null;
  /** Settings toggle (specs/05): soft aim assist on by default. */
  aimAssistEnabled = true;
  private cooldown = 0;
  private reloading = 0;

  private readonly tracer: THREE.Line;
  private readonly tracerGeo: THREE.BufferGeometry;
  private tracerLife = 0;
  private readonly _dir = new THREE.Vector3();
  private readonly _to = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.tracerGeo = new THREE.BufferGeometry();
    this.tracerGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
    this.tracer = new THREE.Line(
      this.tracerGeo,
      new THREE.LineBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.9 }),
    );
    this.tracer.visible = false;
    this.tracer.frustumCulled = false;
    scene.add(this.tracer);
  }

  get usingPistol(): boolean {
    return this.pistolOwned && this.magazine + this.ammo > 0;
  }

  buyPistolAndAmmo(): void {
    this.pistolOwned = true;
    this.ammo += config.playerCombat.startingAmmo;
    if (this.magazine === 0) this.reload();
  }

  private reload(): void {
    const need = config.playerCombat.pistolMag - this.magazine;
    const take = Math.min(need, this.ammo);
    if (take > 0) {
      this.ammo -= take;
      this.magazine += take;
      this.reloading = config.playerCombat.reloadSeconds;
    }
  }

  update(dt: number): void {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.reloading > 0) this.reloading -= dt;
    if (this.tracerLife > 0) {
      this.tracerLife -= dt;
      if (this.tracerLife <= 0) this.tracer.visible = false;
    }
  }

  /**
   * LMB pressed: resolve the attack. `camera` supplies the aim ray on foot;
   * fists use the player position + facing.
   */
  attack(
    camera: THREE.PerspectiveCamera,
    playerPos: THREE.Vector3,
    playerYaw: number,
    targets: readonly HitTarget[],
  ): AttackResult {
    const c = config.playerCombat;
    if (this.cooldown > 0 || this.reloading > 0) return { type: 'none', target: null, damage: 0 };

    if (this.usingPistol) {
      if (this.magazine === 0) {
        this.reload();
        return { type: 'none', target: null, damage: 0 };
      }
      this.magazine--;
      this.cooldown = c.pistolCooldown;
      if (this.magazine === 0 && this.ammo > 0) this.reload();

      camera.getWorldDirection(this._dir);
      // Spread.
      const spread = c.pistolSpreadDeg * DEG;
      this._dir.x += (Math.random() - 0.5) * spread;
      this._dir.y += (Math.random() - 0.5) * spread;
      this._dir.z += (Math.random() - 0.5) * spread;
      this._dir.normalize();

      // Aim assist: nearest target inside the cone wins (deterministic
      // over iteration order); occlusion is the caller's job via canHit.
      const coneCos = Math.cos((this.aimAssistEnabled ? c.aimAssistConeDeg : 1.5) * DEG);
      let best: HitTarget | null = null;
      let bestDist = Infinity;
      for (const target of targets) {
        this._to.set(target.x - camera.position.x, target.y - camera.position.y, target.z - camera.position.z);
        const dist = this._to.length();
        if (dist > c.pistolRange) continue;
        this._to.normalize();
        const dot = this._to.dot(this._dir);
        if (dot < coneCos) continue;
        if (this.canHit && !this.canHit(camera.position, target)) continue; // wall between
        if (dist < bestDist) {
          best = target;
          bestDist = dist;
        }
      }

      const endDist = best ? bestDist : c.pistolRange * 0.6;
      this.showTracer(camera.position, best ? this._to.set(best.x, best.y, best.z) : this._to.copy(camera.position).addScaledVector(this._dir, endDist));
      return { type: 'shot', target: best, damage: c.pistolDamage };
    }

    // Fists: nearest target within range, in front.
    this.cooldown = c.fistCooldown;
    const fx = Math.sin(playerYaw);
    const fz = Math.cos(playerYaw);
    let punchTarget: HitTarget | null = null;
    let punchDist = c.fistRange + 0.4;
    for (const target of targets) {
      if (target.kind === 'car') continue;
      const dx = target.x - playerPos.x;
      const dz = target.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d > punchDist) continue;
      if ((dx * fx + dz * fz) / (d || 1) < 0.3) continue; // behind us
      punchDist = d;
      punchTarget = target;
    }
    return { type: 'punch', target: punchTarget, damage: c.fistDamage };
  }

  private showTracer(from: THREE.Vector3, to: THREE.Vector3): void {
    const pos = this.tracerGeo.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, from.x, from.y - 0.15, from.z);
    pos.setXYZ(1, to.x, to.y, to.z);
    pos.needsUpdate = true;
    this.tracer.visible = true;
    this.tracerLife = 0.06;
  }
}
