/**
 * Generic object pool (specs/01: zero allocations per frame in update paths).
 * Peds, traffic, bullets, particles, and audio voices acquire from here
 * instead of allocating. The pool grows on demand and never shrinks; release
 * discipline is on the caller (no double-release guard, by design — keep it
 * allocation-free).
 */
export class Pool<T> {
  private readonly free: T[] = [];
  private activeCount = 0;

  constructor(
    private readonly factory: () => T,
    private readonly reset: (item: T) => void = () => {},
    prealloc = 0,
  ) {
    for (let i = 0; i < prealloc; i++) this.free.push(factory());
  }

  acquire(): T {
    const item = this.free.pop() ?? this.factory();
    this.activeCount++;
    return item;
  }

  release(item: T): void {
    this.reset(item);
    this.free.push(item);
    this.activeCount--;
  }

  get active(): number {
    return this.activeCount;
  }

  get available(): number {
    return this.free.length;
  }
}
