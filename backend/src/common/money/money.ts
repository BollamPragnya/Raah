export type CurrencyCode = string;

export class MoneyError extends Error {}

/**
 * Immutable money value object. Amounts are integer minor units (paise for
 * INR) so floats never touch a rupee. All arithmetic is currency-checked.
 */
export class Money {
  private constructor(
    readonly amount: number,
    readonly currency: CurrencyCode,
  ) {}

  static of(amount: number, currency: CurrencyCode = 'INR'): Money {
    if (!Number.isSafeInteger(amount)) {
      throw new MoneyError(`Money amount must be a safe integer of minor units, got ${amount}`);
    }
    if (!/^[A-Z]{3}$/.test(currency)) throw new MoneyError(`Invalid currency ${currency}`);
    return new Money(amount, currency);
  }

  static zero(currency: CurrencyCode = 'INR'): Money {
    return new Money(0, currency);
  }

  /** From a major-unit decimal such as 1499.50; rounds half away from zero. */
  static fromMajor(major: number, currency: CurrencyCode = 'INR'): Money {
    return Money.of(roundHalfAwayFromZero(major * 100), currency);
  }

  plus(other: Money): Money {
    this.assertSame(other);
    return Money.of(this.amount + other.amount, this.currency);
  }

  minus(other: Money): Money {
    this.assertSame(other);
    return Money.of(this.amount - other.amount, this.currency);
  }

  times(factor: number): Money {
    return Money.of(roundHalfAwayFromZero(this.amount * factor), this.currency);
  }

  /** Percentage expressed in basis points (1% = 100 bps) to avoid float drift. */
  percentBps(bps: number): Money {
    return Money.of(roundHalfAwayFromZero((this.amount * bps) / 10_000), this.currency);
  }

  negate(): Money {
    return Money.of(-this.amount, this.currency);
  }

  min(other: Money): Money {
    this.assertSame(other);
    return this.amount <= other.amount ? this : other;
  }

  max(other: Money): Money {
    this.assertSame(other);
    return this.amount >= other.amount ? this : other;
  }

  /** Splits into n parts that always sum to the original amount. */
  allocate(parts: number): Money[] {
    if (!Number.isInteger(parts) || parts <= 0) throw new MoneyError('parts must be a positive integer');
    const base = Math.trunc(this.amount / parts);
    let remainder = this.amount - base * parts;
    const step = remainder >= 0 ? 1 : -1;
    return Array.from({ length: parts }, () => {
      const extra = remainder !== 0 ? step : 0;
      remainder -= extra;
      return Money.of(base + extra, this.currency);
    });
  }

  isZero(): boolean {
    return this.amount === 0;
  }

  isNegative(): boolean {
    return this.amount < 0;
  }

  gt(other: Money): boolean {
    this.assertSame(other);
    return this.amount > other.amount;
  }

  gte(other: Money): boolean {
    this.assertSame(other);
    return this.amount >= other.amount;
  }

  lt(other: Money): boolean {
    return other.gt(this);
  }

  equals(other: Money): boolean {
    return this.currency === other.currency && this.amount === other.amount;
  }

  toMajorString(): string {
    const sign = this.amount < 0 ? '-' : '';
    const abs = Math.abs(this.amount);
    return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
  }

  toJSON(): { amount: number; currency: string } {
    return { amount: this.amount, currency: this.currency };
  }

  private assertSame(other: Money): void {
    if (other.currency !== this.currency) {
      throw new MoneyError(`Currency mismatch: ${this.currency} vs ${other.currency}`);
    }
  }
}

export function roundHalfAwayFromZero(n: number): number {
  return n < 0 ? -Math.round(-n) : Math.round(n);
}
