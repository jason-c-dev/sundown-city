/**
 * Typed EventBus (specs/01). Systems communicate through events, never by
 * importing each other's live instances. Emitters do not know listeners;
 * missions listen to gameplay, gameplay never imports missions.
 */

export type CrimeKind =
  | 'bump_ped'
  | 'ko_ped'
  | 'carjack'
  | 'gunshot'
  | 'hit_cop'
  | 'cop_down';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** The event catalog. Keep this union exhaustive as systems grow. */
export interface GameEvents {
  WORLD_READY: void;
  CHUNK_LOADED: { cx: number; cz: number };
  PLAYER_ENTERED_CAR: { carId: number };
  PLAYER_EXITED_CAR: { carId: number };
  CRIME_COMMITTED: { kind: CrimeKind; pos: Vec3Like; points: number };
  HEAT_CHANGED: { stars: number; points: number };
  PLAYER_BUSTED: void;
  PLAYER_WASTED: void;
  SHOT_FIRED: { pos: Vec3Like };
  PED_HURT: { id: number; pos: Vec3Like };
  CAR_DESTROYED: { id: number; pos: Vec3Like };
  MISSION_STARTED: { id: string };
  MISSION_STEP_DONE: { id: string; step: number };
  MISSION_COMPLETED: { id: string };
  MISSION_FAILED: { id: string; reason: string };
  MONEY_CHANGED: { delta: number; total: number };
  TIME_OF_DAY: { hour: number };
  RADIO_STATION: { name: string };
}

export type EventKey = keyof GameEvents;
type VoidKeys = { [K in EventKey]: GameEvents[K] extends void ? K : never }[EventKey];
type PayloadKeys = Exclude<EventKey, VoidKeys>;

type StoredListener = ((payload: unknown) => void) | null;

export class EventBus {
  private readonly listeners = new Map<EventKey, StoredListener[]>();
  private emitting = 0;
  private dirty = false;

  /** Subscribe; returns an unsubscribe function. */
  on<K extends EventKey>(type: K, fn: (payload: GameEvents[K]) => void): () => void {
    let arr = this.listeners.get(type);
    if (!arr) {
      arr = [];
      this.listeners.set(type, arr);
    }
    arr.push(fn as StoredListener);
    return () => this.off(type, fn);
  }

  /** Subscribe for a single delivery. */
  once<K extends EventKey>(type: K, fn: (payload: GameEvents[K]) => void): () => void {
    const un = this.on(type, (payload) => {
      un();
      fn(payload);
    });
    return un;
  }

  off<K extends EventKey>(type: K, fn: (payload: GameEvents[K]) => void): void {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn as StoredListener);
    if (i === -1) return;
    if (this.emitting > 0) {
      // Removal during emit: null the slot so the live index loop stays valid,
      // compact once the emit stack unwinds.
      arr[i] = null;
      this.dirty = true;
    } else {
      arr.splice(i, 1);
    }
  }

  emit<K extends PayloadKeys>(type: K, payload: GameEvents[K]): void;
  emit<K extends VoidKeys>(type: K): void;
  emit(type: EventKey, payload?: unknown): void {
    const arr = this.listeners.get(type);
    if (!arr) return;
    this.emitting++;
    try {
      // Length is captured up front: listeners added during an emit are
      // deliberately deferred to the next emit of this event.
      const len = arr.length;
      for (let i = 0; i < len; i++) {
        const fn = arr[i];
        if (fn) fn(payload);
      }
    } finally {
      this.emitting--;
      if (this.emitting === 0 && this.dirty) {
        this.compact();
        this.dirty = false;
      }
    }
  }

  private compact(): void {
    for (const arr of this.listeners.values()) {
      for (let i = arr.length - 1; i >= 0; i--) {
        if (arr[i] === null) arr.splice(i, 1);
      }
    }
  }
}
