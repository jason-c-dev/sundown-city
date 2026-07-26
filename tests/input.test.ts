import { describe, expect, it } from 'vitest';
import { Input } from '../src/core/input';

const key = (code: string, repeat = false): { code: string; repeat: boolean; preventDefault(): void } => ({
  code,
  repeat,
  preventDefault() {},
});

describe('Input', () => {
  it('press produces one edge, consumed by endStep; held state persists', () => {
    const input = new Input();
    input.handleKeyDown(key('Space'));
    expect(input.pressed('jump')).toBe(true);
    expect(input.down('jump')).toBe(true);

    input.endStep();
    expect(input.pressed('jump')).toBe(false); // edge consumed by the step
    expect(input.down('jump')).toBe(true); // still held

    input.handleKeyUp(key('Space'));
    expect(input.released('jump')).toBe(true);
    expect(input.down('jump')).toBe(false);
    input.endStep();
    expect(input.released('jump')).toBe(false);
  });

  it('a press latches across zero-step frames until a step consumes it', () => {
    const input = new Input();
    input.handleKeyDown(key('KeyE'));
    // No endStep between (zero-step frames on a high-Hz display): the edge
    // must survive until the next fixed step reads it.
    expect(input.pressed('interact')).toBe(true);
    expect(input.pressed('interact')).toBe(true);
    input.endStep();
    expect(input.pressed('interact')).toBe(false);
  });

  it('OS key-repeat does not re-fire edges', () => {
    const input = new Input();
    input.handleKeyDown(key('KeyW'));
    input.endStep();
    input.handleKeyDown(key('KeyW', true));
    input.handleKeyDown(key('KeyW')); // even a non-repeat dup while held
    expect(input.pressed('moveForward')).toBe(false);
    expect(input.down('moveForward')).toBe(true);
  });

  it('dual-bound action stays down until the last key releases', () => {
    const input = new Input();
    input.handleKeyDown(key('ShiftLeft'));
    input.handleKeyDown(key('ShiftRight'));
    input.endStep();

    input.handleKeyUp(key('ShiftLeft'));
    expect(input.down('sprint')).toBe(true); // right shift still held
    expect(input.released('sprint')).toBe(false);

    input.handleKeyUp(key('ShiftRight'));
    expect(input.down('sprint')).toBe(false);
    expect(input.released('sprint')).toBe(true);
  });

  it('blur emits released edges for held actions and clears state', () => {
    const input = new Input();
    input.handleKeyDown(key('KeyW'));
    input.handleKeyDown(key('ShiftLeft'));
    input.endStep();

    input.handleBlur();
    expect(input.down('moveForward')).toBe(false);
    expect(input.down('sprint')).toBe(false);
    expect(input.released('moveForward')).toBe(true);
    expect(input.released('sprint')).toBe(true);

    // Re-press after blur works from a clean slate.
    input.endStep();
    input.handleKeyDown(key('KeyW'));
    expect(input.pressed('moveForward')).toBe(true);
  });

  it('framePressed is frame-scoped and independent of endStep', () => {
    const input = new Input();
    input.handleKeyDown(key('F3'));
    expect(input.framePressed('debugOverlay')).toBe(true);
    // Fixed-step consumption does not eat the UI edge...
    input.endStep();
    expect(input.framePressed('debugOverlay')).toBe(true);
    expect(input.pressed('debugOverlay')).toBe(false);
    // ...but the end of the rendered frame does.
    input.endFrame();
    expect(input.framePressed('debugOverlay')).toBe(false);
  });

  it('unbound codes are ignored', () => {
    const input = new Input();
    input.handleKeyDown(key('KeyQ'));
    expect(input.pressed('jump')).toBe(false);
    expect(input.down('jump')).toBe(false);
  });

  it('mouse buttons track edges and holds; deltas accumulate and consume', () => {
    const input = new Input();
    input.handleMouseDown({ button: 0 });
    expect(input.mouseButtonPressed(0)).toBe(true);
    expect(input.mouseButton(0)).toBe(true);
    input.endStep();
    expect(input.mouseButtonPressed(0)).toBe(false);
    expect(input.mouseButton(0)).toBe(true);
    input.handleMouseUp({ button: 0 });
    expect(input.mouseButton(0)).toBe(false);

    input.handleMouseMove({ movementX: 3, movementY: -2 });
    input.handleMouseMove({ movementX: 1, movementY: 1 });
    const delta = { x: 0, y: 0 };
    input.consumeMouseDelta(delta);
    expect(delta).toEqual({ x: 4, y: -1 });
    input.consumeMouseDelta(delta);
    expect(delta).toEqual({ x: 0, y: 0 });
  });
});
