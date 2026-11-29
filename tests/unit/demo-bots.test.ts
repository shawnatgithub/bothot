import { describe, expect, it } from 'vitest';
import {
  buildDemoBotRecords,
  isDemoSlug,
  loadDemoDataset,
  validateDemoDataset,
  validateLocalDatabaseUrl,
} from '../../scripts/seed-demo-bots';

describe('local demo bot dataset', () => {
  it('loads 120 unique public candidates within the summary limit', () => {
    const dataset = loadDemoDataset();

    expect(dataset.entries).toHaveLength(120);
    expect(new Set(dataset.entries.map((entry) => entry.officialUrl)).size).toBe(120);
    expect(new Set(dataset.entries.map((entry) => entry.slug)).size).toBe(120);
    expect(dataset.entries.every((entry) => entry.summaryEn.length <= 140)).toBe(true);
    expect(dataset.entries.every((entry) => /^https:\/\/x\.ai\/bot\/[A-Za-z0-9_-]+$/.test(entry.officialUrl))).toBe(true);
    expect(Object.fromEntries(
      [...new Set(dataset.entries.map((entry) => entry.catalogCategory))].map((category) => [
        category,
        dataset.entries.filter((entry) => entry.catalogCategory === category).length,
      ]),
    )).toEqual({
      'coding-shipping': 15,
      'content-publishing': 15,
      'customer-sales': 15,
      'finance-ops': 15,
      'inbox-calendar': 15,
      'personal-admin': 15,
      'research-briefings': 15,
      'teams-handoffs': 15,
    });
  });

  it('builds normalized records without raw prompt storage', () => {
    const records = buildDemoBotRecords(loadDemoDataset());

    expect(records).toHaveLength(120);
    expect(records.every((record) => record.rawStorageKey === null)).toBe(true);
    expect(records.every((record) => record.canonicalKey === `x.ai${new URL(record.officialUrl).pathname}`)).toBe(true);
    expect(records.every((record) => record.safetyLevel === 'gray')).toBe(true);
    expect(records.every((record) => record.citations.length === 0)).toBe(true);
    expect(records.every((record) => record.connectors.length === 0)).toBe(true);
  });

  it('rejects duplicate URLs and oversized summaries', () => {
    const duplicate = loadDemoDataset();
    duplicate.entries[1].officialUrl = duplicate.entries[0].officialUrl;
    expect(() => validateDemoDataset(duplicate)).toThrow(/unique/i);

    const oversized = loadDemoDataset();
    oversized.entries[0].summaryEn = 'x'.repeat(141);
    expect(() => validateDemoDataset(oversized)).toThrow(/140/);
  });

  it('limits cleanup to the demo slug namespace', () => {
    expect(isDemoSlug('demo-pfp-bot-123456789abc')).toBe(true);
    expect(isDemoSlug('pfp-bot')).toBe(false);
    expect(isDemoSlug('demolition-bot')).toBe(false);
  });

  it('refuses non-loopback or non-BotHot database targets', () => {
    expect(() => validateLocalDatabaseUrl('postgresql://user:pass@127.0.0.1:5432/bothot')).not.toThrow();
    expect(() => validateLocalDatabaseUrl('postgresql://user:pass@localhost:5432/bothot_demo')).not.toThrow();
    expect(() => validateLocalDatabaseUrl('postgresql://user:pass@db.example.com:5432/bothot')).toThrow(/loopback/);
    expect(() => validateLocalDatabaseUrl('postgresql://user:pass@127.0.0.1:5432/other')).toThrow(/BotHot/);
  });
});
