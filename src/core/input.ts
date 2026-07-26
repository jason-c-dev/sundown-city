/**
 * Action-mapped keyboard/mouse state (specs/05). Systems read actions, never
 * key codes. Space maps to `jump`; the vehicle system reads it as handbrake.
 *
 * Edge semantics are fixed-step-scoped (specs/01 consumes input inside the
 * fixed update): endStep() is called after each fixed step, so a press is
 * seen by exactly one step, and a press landing on a zero-step frame (high-Hz
 * displays) latches until the next step runs.
 */
export type Action =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'jump'
  | 'interact'
  | 'horn'
  | 'cameraToggle'
  | 'radioCycle'
  | 'fullMap'
  | 'pause'
  | 'debugOverlay';

const DEFAULT_BINDINGS: Readonly<Record<string, Action>> = {
  KeyW: 'moveForward',
  KeyS: 'moveBack',
  KeyA: 'moveLeft',
  KeyD: 'moveRight',
  ShiftLeft: 'sprint',
  ShiftRight: 'sprint',
  Space: 'jump',
  KeyE: 'interact',
  KeyF: 'horn',
  KeyC: 'cameraToggle',
  KeyR: 'radioCycle',
  KeyM: 'fullMap',
  Escape: 'pause',
  F3: 'debugOverlay',
};

/** Mouse buttons by DOM index: 0 attack/fire, 2 aim. */
export const MOUSE_ATTACK = 0;
export const MOUSE_AIM = 2;

/** Structural event shapes so tests can drive the handlers without a DOM. */
export interface KeyEventLike {
  code: string;
  repeat: boolean;
  preventDefault(): void;
}
export interface MouseMoveLike {
  movementX: number;
  movementY: number;
}
export interface MouseButtonLike {
  button: number;
}

export class Input {
  private readonly bindings = DEFAULT_BINDINGS;
  /** Physical key codes currently held — dedupes OS repeats and re-entry. */
  private readonly physicallyDown = new Set<string>();
  /** How many bound keys currently hold each action (ShiftLeft + ShiftRight). */
  private readonly heldCount = new Map<Action, number>();
  private readonly downSet = new Set<Action>();
  private readonly pressedSet = new Set<Action>();
  private readonly releasedSet = new Set<Action>();
  /** Render-frame-scoped press edges for UI (overlay, menus) — see framePressed. */
  private readonly framePressedSet = new Set<Action>();
  private readonly mouseDownSet = new Set<number>();
  private readonly mousePressedSet = new Set<number>();
  private mouseDX = 0;
  private mouseDY = 0;

  handleKeyDown(e: KeyEventLike): void {
    const action = this.bindings[e.code];
    if (!action) return;
    e.preventDefault();
    if (e.repeat || this.physicallyDown.has(e.code)) return;
    this.physicallyDown.add(e.code);
    const held = (this.heldCount.get(action) ?? 0) + 1;
    this.heldCount.set(action, held);
    if (held === 1) {
      this.downSet.add(action);
      this.pressedSet.add(action);
      this.framePressedSet.add(action);
    }
  }

  handleKeyUp(e: KeyEventLike): void {
    const action = this.bindings[e.code];
    if (!action) return;
    e.preventDefault();
    if (!this.physicallyDown.delete(e.code)) return;
    const held = (this.heldCount.get(action) ?? 1) - 1;
    this.heldCount.set(action, held);
    if (held <= 0) {
      this.downSet.delete(action);
      this.releasedSet.add(action);
    }
  }

  handleMouseMove(e: MouseMoveLike): void {
    this.mouseDX += e.movementX;
    this.mouseDY += e.movementY;
  }

  handleMouseDown(e: MouseButtonLike): void {
    if (!this.mouseDownSet.has(e.button)) {
      this.mouseDownSet.add(e.button);
      this.mousePressedSet.add(e.button);
    }
  }

  handleMouseUp(e: MouseButtonLike): void {
    this.mouseDownSet.delete(e.button);
  }

  /**
   * Focus loss: everything held gets a released edge (so latching consumers
   * unwind — no stuck sprint after alt-tab), then all held state clears.
   */
  handleBlur(): void {
    for (const action of this.downSet) this.releasedSet.add(action);
    this.downSet.clear();
    this.heldCount.clear();
    this.physicallyDown.clear();
    this.mouseDownSet.clear();
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => this.handleKeyDown(e);
  private readonly onKeyUp = (e: KeyboardEvent): void => this.handleKeyUp(e);
  private readonly onMouseMove = (e: MouseEvent): void => this.handleMouseMove(e);
  private readonly onMouseDown = (e: MouseEvent): void => this.handleMouseDown(e);
  private readonly onMouseUp = (e: MouseEvent): void => this.handleMouseUp(e);
  private readonly onContextMenu = (e: Event): void => e.preventDefault();
  private readonly onBlur = (): void => this.handleBlur();

  attach(target: Window): void {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('mousemove', this.onMouseMove);
    target.addEventListener('mousedown', this.onMouseDown);
    target.addEventListener('mouseup', this.onMouseUp);
    target.addEventListener('contextmenu', this.onContextMenu);
    target.addEventListener('blur', this.onBlur);
  }

  detach(target: Window): void {
    target.removeEventListener('keydown', this.onKeyDown);
    target.removeEventListener('keyup', this.onKeyUp);
    target.removeEventListener('mousemove', this.onMouseMove);
    target.removeEventListener('mousedown', this.onMouseDown);
    target.removeEventListener('mouseup', this.onMouseUp);
    target.removeEventListener('contextmenu', this.onContextMenu);
    target.removeEventListener('blur', this.onBlur);
  }

  /** Held right now. */
  down(action: Action): boolean {
    return this.downSet.has(action);
  }

  /** Went down since the last consumed fixed step. */
  pressed(action: Action): boolean {
    return this.pressedSet.has(action);
  }

  /**
   * Claim a press exclusively (spray shop vs exit-car both listen on E):
   * returns true once and hides the edge from later readers this step.
   */
  consumePressed(action: Action): boolean {
    if (!this.pressedSet.has(action)) return false;
    this.pressedSet.delete(action);
    return true;
  }

  /**
   * Went down since the last rendered frame. UI reads this (overlay, pause
   * menu): it works even when the simulation is paused and fixed steps are
   * not running.
   */
  framePressed(action: Action): boolean {
    return this.framePressedSet.has(action);
  }

  /** Went up since the last consumed fixed step. */
  released(action: Action): boolean {
    return this.releasedSet.has(action);
  }

  mouseButton(button: number): boolean {
    return this.mouseDownSet.has(button);
  }

  mouseButtonPressed(button: number): boolean {
    return this.mousePressedSet.has(button);
  }

  /** Accumulated mouse delta since last call; consuming zeroes it. */
  consumeMouseDelta(out: { x: number; y: number }): void {
    out.x = this.mouseDX;
    out.y = this.mouseDY;
    this.mouseDX = 0;
    this.mouseDY = 0;
  }

  /**
   * Clear fixed-step edge state. Call after EACH fixed step (the loop owner
   * does this), never per rendered frame — see the class doc for why.
   */
  endStep(): void {
    this.pressedSet.clear();
    this.releasedSet.clear();
    this.mousePressedSet.clear();
  }

  /** Clear frame-scoped UI edges. Call once at the end of every rendered frame. */
  endFrame(): void {
    this.framePressedSet.clear();
  }
}
