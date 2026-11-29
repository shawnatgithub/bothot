const DAY_MS = 86_400_000;

export function utcDate(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function addUtcDays(value: Date, days: number): Date {
  return new Date(value.getTime() + days * DAY_MS);
}

export function calendarDaysBetween(later: Date, earlier: Date): number {
  return Math.round((utcDate(later).getTime() - utcDate(earlier).getTime()) / DAY_MS);
}

export function isWithinWindow(value: Date, start: Date, end: Date): boolean {
  const time = value.getTime();
  return time >= start.getTime() && time <= end.getTime();
}

export function trendingDecay(citedAt: Date, snapshotAt: Date, g: number): number {
  const ageDays = Math.max(0, (snapshotAt.getTime() - citedAt.getTime()) / DAY_MS);
  return (2 / (ageDays + 2)) ** g;
}
