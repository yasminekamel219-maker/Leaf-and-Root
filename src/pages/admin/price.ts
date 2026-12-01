/**
 * Converts a dollar amount typed by an admin ("12", "12.5", "12.50") to integer cents without
 * floating-point maths. Returns null unless it is 0.01–100000.00 with at most two decimals.
 */
export function parseDollars(input: string): number | null {
  const match = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return cents >= 1 && cents <= 10_000_000 ? cents : null;
}

export function centsToDollars(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}
