import { describe, expect, it, vi } from 'vitest';
import { Pool } from '../src/core/pool';

describe('Pool', () => {
  it('preallocates and reuses instances', () => {
    let built = 0;
    const pool = new Pool(
      () => {
        built++;
        return { v: 0 };
      },
      (item) => {
        item.v = 0;
      },
      2,
    );
    expect(built).toBe(2);
    expect(pool.available).toBe(2);

    const a = pool.acquire();
    const b = pool.acquire();
    expect(built).toBe(2);
    expect(pool.active).toBe(2);
    expect(pool.available).toBe(0);

    pool.release(a);
    const c = pool.acquire();
    expect(c).toBe(a);
    expect(built).toBe(2);
    pool.release(b);
    pool.release(c);
    expect(pool.active).toBe(0);
  });

  it('grows on demand past prealloc', () => {
    let built = 0;
    const pool = new Pool(() => ({ id: built++ }));
    const a = pool.acquire();
    const b = pool.acquire();
    expect(built).toBe(2);
    expect(a).not.toBe(b);
    expect(pool.active).toBe(2);
  });

  it('calls reset on release', () => {
    const reset = vi.fn();
    const pool = new Pool(() => ({}), reset);
    const item = pool.acquire();
    pool.release(item);
    expect(reset).toHaveBeenCalledWith(item);
  });
});
