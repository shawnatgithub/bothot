import { describe, expect, it } from 'vitest';
import {
  addUtcDays,
  calendarDaysBetween,
  isWithinWindow,
  trendingDecay,
  utcDate,
} from '../../../src/lib/ranking/time';

describe('ranking time helpers', () => {
  it('normalizes to UTC midnight', () => {
    expect(utcDate(new Date('2026-11-24T18:30:00Z')).toISOString()).toBe(
      '2026-11-24T00:00:00.000Z',
    );
  });

  it('adds calendar days across a month boundary', () => {
    expect(addUtcDays(new Date('2026-01-31T00:00:00Z'), 1).toISOString()).toBe(
      '2026-02-01T00:00:00.000Z',
    );
  });

  it('uses inclusive rolling-window boundaries', () => {
    const start = new Date('2026-11-17T00:00:00Z');
    const end = new Date('2026-11-24T00:00:00Z');
    expect(isWithinWindow(start, start, end)).toBe(true);
    expect(isWithinWindow(end, start, end)).toBe(true);
    expect(isWithinWindow(new Date('2026-11-16T23:59:59Z'), start, end)).toBe(false);
  });

  it('calculates calendar-day distance and decay', () => {
    const now = new Date('2026-11-24T00:00:00Z');
    expect(calendarDaysBetween(now, new Date('2026-11-17T00:00:00Z'))).toBe(7);
    expect(trendingDecay(now, now, 1.8)).toBe(1);
    expect(trendingDecay(new Date('2026-11-22T00:00:00Z'), now, 1.8)).toBeCloseTo(
      0.5 ** 1.8,
    );
  });
});
