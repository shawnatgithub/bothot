import { describe, expect, it } from 'vitest';

import {
  buildImportRecords,
  computeContentHash,
  resolveSlug,
  stableId,
} from '../../../src/lib/adapters/import-plan';
import type { CatalogCandidate } from '../../../src/lib/adapters/catalog';
import type { AuditRecord } from '../../../scripts/collection/audit-candidates';

const CTX = { runId: 'run-2026-11-28', importedAt: '2026-11-28T00:00:00.000Z' };

function candidate(overrides: Partial<CatalogCandidate> = {}): CatalogCandidate {
  return {
    slug: 'sample-bot',
    name: 'Sample Bot',
    officialUrl: 'https://x.ai/bot/AbcDef123456',
    canonicalKey: 'x.ai/bot/AbcDef123456',
    authorHandle: 'janedoe',
    authorDisplayName: 'Jane',
    authorUrl: null,
    authorGithub: null,
    category: 'dev',
    catalogCategory: 'coding-shipping',
    summaryEn: 'A well-documented assistant that drafts weekly reports.',
    summaryZh: '撰写每周报告的助手',
    summaryZhProofread: false,
    source: 'github',
    catalogSource: null,
    catalogSlug: 'sample-bot',
    catalogShelf: 'raw',
    catalogUpdated: '2026-10-01',
    license: 'CC0-1.0',
    sourceRepository: 'https://github.com/example/awesome-bots',
    sourceFile: 'catalog.json',
    sourceFileSha256: 'abc123',
    retrievedAt: '2026-11-28T00:00:00.000Z',
    tags: [],
    catalogReviewed: false,
    connectorsRaw: [],
    connectorKeys: [],
    mcpCustom: false,
    hasRoutine: false,
    outboundUrls: [],
    citation: null,
    suspectedDuplicate: null,
    ...overrides,
  };
}

function audit(overrides: Partial<AuditRecord> = {}): AuditRecord {
  return {
    catalogSlug: 'sample-bot',
    name: 'Sample Bot',
    officialUrl: 'https://x.ai/bot/AbcDef123456',
    canonicalKey: 'x.ai/bot/AbcDef123456',
    risk: 'low',
    safetyLevel: 'gray',
    ruleHits: [],
    auditMode: 'auto',
    subTags: [],
    zhProofread: false,
    scannedAt: '2026-11-28T01:00:00.000Z',
    ...overrides,
  };
}

describe('stableId', () => {
  it('produces deterministic prefixed ids from the canonical key', () => {
    const first = stableId('bot', 'x.ai/bot/AbcDef123456');
    const second = stableId('bot', 'x.ai/bot/AbcDef123456');
    expect(first).toBe(second);
    expect(first).toMatch(/^bot-[0-9a-f]{20}$/);
    expect(stableId('bot', 'x.ai/bot/OtherKey12345')).not.toBe(first);
  });
});

describe('computeContentHash', () => {
  it('is deterministic and only covers public summary plus audit inputs', () => {
    const base = {
      canonicalKey: 'x.ai/bot/AbcDef123456',
      summaryEn: 'summary',
      summaryZh: '摘要',
      ruleHits: [{ rule_id: 'G-01', evidence_en: 'scripts', evidence_zh: '脚本' }],
      connectorKeys: [] as string[],
      outboundUrls: [] as string[],
    };
    const same = computeContentHash(base);
    expect(same).toBe(computeContentHash({ ...base }));
    expect(same).toMatch(/^[0-9a-f]{64}$/);
    expect(computeContentHash({ ...base, summaryEn: 'other' })).not.toBe(same);
    expect(computeContentHash({ ...base, ruleHits: [] })).not.toBe(same);
    expect(computeContentHash({ ...base, outboundUrls: ['https://a.example.com'] })).not.toBe(same);
  });
});

describe('resolveSlug', () => {
  it('keeps safe unique slugs untouched', () => {
    const result = resolveSlug(candidate(), new Set(['other']));
    expect(result).toEqual({ slug: 'sample-bot', renamed: false, reason: null });
  });

  it('renames demo-prefixed slugs out of the demo namespace', () => {
    const result = resolveSlug(candidate({ slug: 'demo-video', catalogSlug: 'demo-video' }), new Set());
    expect(result.renamed).toBe(true);
    expect(result.slug).toBe('video-catalog');
    expect(result.slug.startsWith('demo-')).toBe(false);
    expect(result.reason).toBe('demo_namespace_reserved');
  });

  it('falls back to a hash suffix when the renamed slug is taken', () => {
    const result = resolveSlug(candidate({ slug: 'sample-bot' }), new Set(['sample-bot']));
    expect(result.renamed).toBe(true);
    expect(result.slug).toMatch(/^sample-bot-[0-9a-f]{6}$/);
    expect(result.reason).toBe('slug_conflict');
  });
});

describe('buildImportRecords', () => {
  it('joins candidates with audits and builds deterministic DB records', () => {
    const withCitation = candidate({
      citation: {
        sourceType: 'x',
        sourceUrl: 'https://x.com/janedoe/status/123',
        citerHandle: 'janedoe',
        isSelfCitation: true,
        citedAt: '2026-11-27',
        detectedAt: CTX.importedAt,
        collectedVia: 'api',
      },
    });
    const auditRecord = audit({
      risk: 'high',
      safetyLevel: 'red',
      ruleHits: [{ rule_id: 'R-03', evidence_en: 'password', evidence_zh: '密码' }],
    });
    const { records, slugRenames } = buildImportRecords([withCitation], [auditRecord], CTX);
    expect(slugRenames).toEqual([]);
    expect(records).toHaveLength(1);
    const record = records[0];
    expect(record.connectorKeys).toEqual([]);
    expect(record.botId).toBe(stableId('bot', record.canonicalKey));
    expect(record.versionId).toBe(stableId('botver', record.canonicalKey));
    expect(record.reportId).toBe(stableId('botrep', record.canonicalKey));
    expect(record.safetyLevel).toBe('red');
    expect(record.ruleHits).toEqual([{ rule_id: 'R-03', evidence_en: 'password', evidence_zh: '密码' }]);
    expect(record.auditMode).toBe('auto');
    expect(record.zhProofread).toBe(false);
    expect(record.subTags).toEqual([]);
    expect(record.rawStorageKey).toBeNull();
    expect(record.scannedAt).toBe('2026-11-28T01:00:00.000Z');
    expect(record.citation).toMatchObject({
      sourceType: 'x',
      isSelfCitation: true,
      isTeamCitation: false,
      citedAt: '2026-11-27',
      collectedVia: 'api',
    });
    expect(record.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(record.categoryKey).toBe('dev');
    expect(record.hasRoutine).toBe(false);
    expect(record.source).toBe('github');
  });

  it.each([
    'http://x.ai/bot/AbcDef123456',
    'https://example.test/bot/AbcDef123456',
    'https://x.ai.evil.test/bot/AbcDef123456',
    'https://x.ai/bot/AbcDef123456?ref=catalog',
    'https://user@x.ai/bot/AbcDef123456',
  ])('rejects a candidate whose official URL is not a direct x.ai Bot URL: %s', (officialUrl) => {
    expect(() => buildImportRecords(
      [candidate({ officialUrl })],
      [audit()],
      CTX,
    )).toThrow(/invalid officialUrl/);
  });

  it('throws when an audit record is missing for a candidate', () => {
    expect(() => buildImportRecords([candidate()], [], CTX)).toThrow(/missing audit record/);
  });
});
