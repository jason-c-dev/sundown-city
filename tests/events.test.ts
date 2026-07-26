import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/core/events';

describe('EventBus', () => {
  it('delivers payloads to listeners in subscription order', () => {
    const bus = new EventBus();
    const calls: string[] = [];
    bus.on('HEAT_CHANGED', (p) => calls.push(`a:${p.stars}`));
    bus.on('HEAT_CHANGED', (p) => calls.push(`b:${p.stars}`));
    bus.emit('HEAT_CHANGED', { stars: 2, points: 80 });
    expect(calls).toEqual(['a:2', 'b:2']);
  });

  it('supports void events without a payload argument', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.on('WORLD_READY', fn);
    bus.emit('WORLD_READY');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe stops delivery', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    const un = bus.on('PLAYER_BUSTED', fn);
    bus.emit('PLAYER_BUSTED');
    un();
    bus.emit('PLAYER_BUSTED');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('once fires exactly once', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.once('MISSION_COMPLETED', fn);
    bus.emit('MISSION_COMPLETED', { id: 'm01' });
    bus.emit('MISSION_COMPLETED', { id: 'm01' });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith({ id: 'm01' });
  });

  it('a listener removing a later listener mid-emit skips it safely', () => {
    const bus = new EventBus();
    const calls: string[] = [];
    const second = (): void => {
      calls.push('second');
    };
    bus.on('SHOT_FIRED', () => {
      calls.push('first');
      bus.off('SHOT_FIRED', second);
    });
    bus.on('SHOT_FIRED', second);
    bus.emit('SHOT_FIRED', { pos: { x: 0, y: 0, z: 0 } });
    expect(calls).toEqual(['first']);
    bus.emit('SHOT_FIRED', { pos: { x: 0, y: 0, z: 0 } });
    expect(calls).toEqual(['first', 'first']);
  });

  it('a listener removing itself mid-emit still lets others run', () => {
    const bus = new EventBus();
    const calls: string[] = [];
    const un = bus.on('PLAYER_WASTED', () => {
      calls.push('self-removing');
      un();
    });
    bus.on('PLAYER_WASTED', () => calls.push('other'));
    bus.emit('PLAYER_WASTED');
    expect(calls).toEqual(['self-removing', 'other']);
    bus.emit('PLAYER_WASTED');
    expect(calls).toEqual(['self-removing', 'other', 'other']);
  });

  it('listeners added during an emit run on the next emit, not the current one', () => {
    const bus = new EventBus();
    const calls: string[] = [];
    bus.on('TIME_OF_DAY', () => {
      calls.push('outer');
      if (calls.length === 1) {
        bus.on('TIME_OF_DAY', () => calls.push('inner'));
      }
    });
    bus.emit('TIME_OF_DAY', { hour: 18 });
    expect(calls).toEqual(['outer']);
    bus.emit('TIME_OF_DAY', { hour: 19 });
    expect(calls).toEqual(['outer', 'outer', 'inner']);
  });

  it('a nested emit dispatches fully inside the outer emit', () => {
    const bus = new EventBus();
    const calls: string[] = [];
    bus.on('CRIME_COMMITTED', () => {
      calls.push('crime');
      bus.emit('HEAT_CHANGED', { stars: 1, points: 20 });
    });
    bus.on('CRIME_COMMITTED', () => calls.push('crime-late'));
    bus.on('HEAT_CHANGED', () => calls.push('heat'));
    bus.emit('CRIME_COMMITTED', { kind: 'carjack', pos: { x: 0, y: 0, z: 0 }, points: 20 });
    expect(calls).toEqual(['crime', 'heat', 'crime-late']);
  });

  it('removing an outer listener from inside a nested emit prevents its call', () => {
    const bus = new EventBus();
    const calls: string[] = [];
    const late = (): void => {
      calls.push('late');
    };
    bus.on('CRIME_COMMITTED', () => {
      calls.push('first');
      bus.emit('HEAT_CHANGED', { stars: 1, points: 20 });
    });
    bus.on('CRIME_COMMITTED', late);
    bus.on('HEAT_CHANGED', () => {
      calls.push('nested');
      bus.off('CRIME_COMMITTED', late);
    });

    bus.emit('CRIME_COMMITTED', { kind: 'carjack', pos: { x: 0, y: 0, z: 0 }, points: 20 });
    expect(calls).toEqual(['first', 'nested']);

    // Compaction after the emit stack unwound: the bus still works cleanly.
    bus.emit('CRIME_COMMITTED', { kind: 'carjack', pos: { x: 0, y: 0, z: 0 }, points: 20 });
    expect(calls).toEqual(['first', 'nested', 'first', 'nested']);
  });

  it('a throwing listener skips later listeners of that emit (fail-fast contract)', () => {
    // Deliberate semantics: the Game loop catches, shows the fatal screen,
    // and halts. This test locks the contract so a change is a decision.
    const bus = new EventBus();
    const calls: string[] = [];
    bus.on('PLAYER_WASTED', () => {
      calls.push('boom');
      throw new Error('boom');
    });
    bus.on('PLAYER_WASTED', () => calls.push('never'));
    expect(() => bus.emit('PLAYER_WASTED')).toThrow('boom');
    expect(calls).toEqual(['boom']);
  });

  it('recovers after a throwing listener', () => {
    const bus = new EventBus();
    const fn = vi.fn();
    bus.on('MONEY_CHANGED', () => {
      throw new Error('boom');
    });
    expect(() => bus.emit('MONEY_CHANGED', { delta: 5, total: 100 })).toThrow('boom');
    bus.on('PLAYER_BUSTED', fn);
    bus.emit('PLAYER_BUSTED');
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
