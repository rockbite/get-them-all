export interface Comparable<T> {
  compareTo(other: T): number;
}

export interface Poolable {
  reset(): void;
}

function isPoolable(value: unknown): value is Poolable {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { reset?: unknown }).reset === "function"
  );
}

/**
 * Caller-owned object pool ported from marble-master. `obtain()` reuses a freed
 * instance (or constructs one once, counted by {@link getCreatedCount}); `free()`
 * returns it. Steady-state allocation is zero after warmup because hot paths
 * obtain/free the same instances. `reset()` is invoked on obtain for Poolables so
 * a reused instance never carries stale state.
 */
export class Pool<T> {
  private readonly usedItems: T[] = [];
  private readonly freeItems: T[] = [];
  private createdCount = 0;

  constructor(private readonly instanceMethod: () => T) {}

  obtain(): T {
    let item = this.freeItems.pop();

    if (!item) {
      item = this.instanceMethod();
      this.createdCount += 1;
    }

    if (isPoolable(item)) {
      item.reset();
    }

    this.usedItems.push(item);

    return item;
  }

  free(item: T): void {
    const index = this.usedItems.indexOf(item);

    if (index > -1) {
      this.usedItems.splice(index, 1);
      this.freeItems.push(item);
    }
  }

  freeAll(items: T[]): void {
    for (const item of items) {
      this.free(item);
    }
  }

  getCreatedCount(): number {
    return this.createdCount;
  }

  getUsedCount(): number {
    return this.usedItems.length;
  }

  getFreeCount(): number {
    return this.freeItems.length;
  }
}

export class StringBuilder {
  private readonly parts: string[] = [];

  append(value: string | number): void {
    const text = value.toString();

    for (let index = 0; index < text.length; index += 1) {
      this.parts.push(text.charAt(index));
    }
  }

  charAt(index: number): string {
    return this.parts[index];
  }

  toString(): string {
    return this.parts.join("");
  }

  setLength(length: number): void {
    this.parts.length = length;
  }

  getLength(): number {
    return this.parts.length;
  }

  contains(char: string): boolean {
    return this.parts.includes(char);
  }
}

export class MathUtils {
  static readonly FLOAT_ROUNDING_ERROR = 0.000001;

  static isEqual(a: number, b: number): boolean {
    return Math.abs(a - b) <= MathUtils.FLOAT_ROUNDING_ERROR;
  }
}
