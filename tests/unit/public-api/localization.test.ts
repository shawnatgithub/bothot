import { describe, expect, it, vi } from 'vitest';

vi.mock('next/cache', () => ({ revalidateTag: vi.fn() }));

import { publicCacheOptions } from '@/lib/public-api/cache';
import {
  addUtcDays,
  isNewBot,
  selectRuleEvidence,
  selectSummary,
  utcDateKey,
  weeklyGrowthRate,
} from '@/lib/public-api/localization';

describe('selectSummary', () => {
  const summary = {
    summaryEn: 'English summary',
    summaryZh: '中文摘要',
    summaryZhProofread: false,
  };

  it('returns English without a machine-translation flag for an English request', () => {
    expect(selectSummary(summary, 'en')).toEqual({
      summary: 'English summary',
      isSummaryMachineTranslated: false,
    });
  });

  it('marks unproofread Chinese summary as machine translated', () => {
    expect(selectSummary(summary, 'zh')).toEqual({
      summary: '中文摘要',
      isSummaryMachineTranslated: true,
    });
  });

  it('does not mark proofread Chinese as machine translated', () => {
    expect(selectSummary({ ...summary, summaryZhProofread: true }, 'zh')).toEqual({
      summary: '中文摘要',
      isSummaryMachineTranslated: false,
    });
  });

  it.each([null, '', '   '])('falls back to English when Chinese is empty (%j)', (summaryZh) => {
    expect(selectSummary({ ...summary, summaryZh }, 'zh')).toEqual({
      summary: 'English summary',
      isSummaryMachineTranslated: false,
    });
  });
});

describe('selectRuleEvidence', () => {
  const evidence = { evidenceEn: 'English evidence', evidenceZh: '中文证据' };

  it('uses English evidence for an English request', () => {
    expect(selectRuleEvidence(evidence, 'en', false)).toBe('English evidence');
  });

  it('falls back the whole Chinese evidence block when proofreading is false', () => {
    expect(selectRuleEvidence(evidence, 'zh', false)).toBe('English evidence');
  });

  it('uses Chinese evidence only after proofreading', () => {
    expect(selectRuleEvidence(evidence, 'zh', true)).toBe('中文证据');
  });

  it.each([null, '', '   '])('falls back to English when Chinese evidence is empty (%j)', (evidenceZh) => {
    expect(selectRuleEvidence({ ...evidence, evidenceZh }, 'zh', true)).toBe('English evidence');
  });
});

describe('isNewBot', () => {
  const snapshotDate = new Date('2026-11-25T23:30:00.000Z');

  it('returns false when the first citation date is missing', () => {
    expect(isNewBot(null, snapshotDate)).toBe(false);
  });

  it('includes the thirtieth UTC calendar day even when elapsed hours exceed thirty days', () => {
    expect(isNewBot(new Date('2026-10-26T23:30:00.000+02:00'), snapshotDate)).toBe(true);
  });

  it('excludes citations older than thirty UTC calendar days', () => {
    expect(isNewBot(new Date('2026-10-25T23:59:59.000Z'), snapshotDate)).toBe(false);
  });

  it('does not mark a future first citation as new', () => {
    expect(isNewBot(new Date('2026-11-26T00:00:00.000Z'), snapshotDate)).toBe(false);
  });

  it('compares UTC dates rather than the calendar date in the input offset', () => {
    expect(isNewBot(new Date('2026-11-24T23:30:00.000-02:00'), snapshotDate)).toBe(true);
  });
});

describe('weeklyGrowthRate', () => {
  it('calculates growth relative to the previous score', () => {
    expect(weeklyGrowthRate(120, 100)).toBe(0.2);
    expect(weeklyGrowthRate(75, 100)).toBe(-0.25);
  });

  it.each([
    [100, null],
    [100, 0],
    [null, 100],
  ] as const)('returns null for current=%j and previous=%j', (current, previous) => {
    expect(weeklyGrowthRate(current, previous)).toBeNull();
  });
});

describe('UTC date helpers', () => {
  it('uses the UTC calendar date regardless of the input offset', () => {
    expect(utcDateKey(new Date('2026-11-25T23:30:00.000-02:00'))).toBe('2026-11-26');
  });

  it('adds UTC days across month and year boundaries without changing the time', () => {
    expect(addUtcDays(new Date('2026-11-25T12:34:56.000Z'), 7).toISOString()).toBe(
      '2026-12-02T12:34:56.000Z',
    );
    expect(addUtcDays(new Date('2026-12-31T12:34:56.000Z'), 1).toISOString()).toBe(
      '2027-01-01T12:34:56.000Z',
    );
  });

  it('supports negative UTC day offsets and leap days', () => {
    expect(addUtcDays(new Date('2024-03-01T00:00:00.000Z'), -1).toISOString()).toBe(
      '2024-02-29T00:00:00.000Z',
    );
  });
});

describe('publicCacheOptions', () => {
  it('uses the shared rankings tag and five-minute revalidation', () => {
    expect(publicCacheOptions()).toEqual({ revalidate: 300, tags: ['rankings'] });
  });

  it('appends resource tags without mutating the caller array', () => {
    const extraTags = ['bot:example'];
    expect(publicCacheOptions(extraTags)).toEqual({
      revalidate: 300,
      tags: ['rankings', 'bot:example'],
    });
    expect(extraTags).toEqual(['bot:example']);
  });
});
