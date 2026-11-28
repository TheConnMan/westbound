// Presentation scale for money. The engine counts whole units; players see each unit as $10,000,
// so every amount on screen is a round multiple of ten thousand. Score is net worth on the same scale.
export const DOLLARS_PER_UNIT = 10_000;

export function toDollars(units: number): number {
  return units * DOLLARS_PER_UNIT;
}

// "$50,000", "-$10,000". Grouping is fixed (a comma every three digits) so output does not depend on locale.
export function formatMoney(units: number): string {
  const digits = String(Math.abs(toDollars(units)));
  let grouped = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) grouped += ",";
    grouped += digits[i];
  }
  return `${units < 0 ? "-" : ""}$${grouped}`;
}
