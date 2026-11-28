// Seeded xorshift32 PRNG and Fisher-Yates shuffle matching docs/RULES.md.
// Zero dependencies; deterministic across all JS runtimes.

const ZERO_SEED_FALLBACK = 0x6d2b79f5;

export class XorShift32 {
  private state: number;

  constructor(seed: number) {
    const normalized = seed >>> 0;
    this.state = normalized === 0 ? ZERO_SEED_FALLBACK : normalized;
  }

  /** Advance one step and return an unsigned 32-bit integer. */
  nextUint32(): number {
    let x = this.state;
    x = (x ^ (x << 13)) >>> 0;
    x = (x ^ (x >>> 17)) >>> 0;
    x = (x ^ (x << 5)) >>> 0;
    this.state = x;
    return x;
  }

  /** Return nextUint32() % choiceCount for choiceCount >= 1. */
  nextIndex(choiceCount: number): number {
    return this.nextUint32() % choiceCount;
  }

  /** In-place Fisher-Yates shuffle from the last index down to 1. */
  shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
      const j = this.nextIndex(i + 1);
      const tmp = items[i]!;
      items[i] = items[j]!;
      items[j] = tmp;
    }
    return items;
  }
}
