import { describe, expect, it } from 'vitest';

import {
  extractGithubOwner,
  extractXHandle,
  buildCandidate,
  collectCatalog,
  deriveConnectors,
  extractOutboundUrls,
  hasClearName,
  hasRoutineMention,
  hasSufficientSummary,
  mapCatalogCategory,
  type RawCatalogEntry,
} from '../../../src/lib/adapters/catalog';

const CTX = {
  sourceRepository: 'https://github.com/example/awesome-bots',
  sourceFile: 'catalog.json',
  sourceFileSha256: 'abc123',
  catalogGeneratedAt: '2026-11-27',
  retrievedAt: '2026-11-28T00:00:00.000Z',
};

function entry(overrides: Partial<RawCatalogEntry> = {}): RawCatalogEntry {
  return {
    slug: 'sample-bot',
    name: 'Sample Bot',
    author: { name: 'Jane', url: 'https://x.com/janedoe' },
    summary: 'A well-documented assistant that drafts weekly reports for your team.',
    summary_zh: '为团队撰写每周报告的助手',
    import: 'https://x.ai/bot/AbcDef123456',
    category: 'coding-shipping',
    tags: ['demo-tag'],
    license: 'CC0-1.0',
    verified: false,
    updated: '2026-10-01',
    shelf: 'raw',
    ...overrides,
  };
}

describe('extractXHandle', () => {
  it('parses x.com handles and strips the @ prefix', () => {
    expect(extractXHandle('https://x.com/janedoe')).toBe('janedoe');
    expect(extractXHandle('https://x.com/@janedoe')).toBe('janedoe');
    expect(extractXHandle('https://x.com/janedoe/status/123')).toBe('janedoe');
    expect(extractXHandle('https://twitter.com/janedoe')).toBe('janedoe');
  });

  it('returns null for reserved paths, other hosts, and missing values', () => {
    expect(extractXHandle('https://x.com/i/connect')).toBeNull();
    expect(extractXHandle('https://x.com/intent/post')).toBeNull();
    expect(extractXHandle('https://github.com/janedoe')).toBeNull();
    expect(extractXHandle(undefined)).toBeNull();
    expect(extractXHandle('not-a-url')).toBeNull();
  });
});

describe('extractGithubOwner', () => {
  it('parses the repository owner from github.com URLs', () => {
    expect(extractGithubOwner('https://github.com/octocat/awesome-list')).toBe('octocat');
  });

  it('returns null for non-github URLs', () => {
    expect(extractGithubOwner('https://x.com/octocat')).toBeNull();
    expect(extractGithubOwner(undefined)).toBeNull();
  });
});

describe('hasClearName', () => {
  it('accepts names with at least two unicode letters including CJK', () => {
    expect(hasClearName('Alfred')).toBe(true);
    expect(hasClearName('减重教练')).toBe(true);
    expect(hasClearName('건축 숏폼 마스터')).toBe(true);
  });

  it('rejects blank names, single-letter names, and symbol-only names', () => {
    expect(hasClearName('  ')).toBe(false);
    expect(hasClearName('.0')).toBe(false);
    expect(hasClearName('𝕏')).toBe(false);
    expect(hasClearName('X10')).toBe(false);
    expect(hasClearName('test')).toBe(false);
    expect(hasClearName('Untitled')).toBe(false);
  });
});

describe('hasSufficientSummary', () => {
  it('requires at least 20 characters of public summary', () => {
    expect(hasSufficientSummary('A well-documented assistant that drafts reports.')).toBe(true);
    expect(hasSufficientSummary('short one')).toBe(false);
    expect(hasSufficientSummary('   ')).toBe(false);
  });
});

describe('mapCatalogCategory', () => {
  it('maps every known catalog category to a BotHot category', () => {
    expect(mapCatalogCategory('coding-shipping')).toBe('dev');
    expect(mapCatalogCategory('content-publishing')).toBe('creator');
    expect(mapCatalogCategory('research-briefings')).toBe('research');
    expect(mapCatalogCategory('customer-sales')).toBe('office');
    expect(mapCatalogCategory('finance-ops')).toBe('office');
    expect(mapCatalogCategory('inbox-calendar')).toBe('office');
    expect(mapCatalogCategory('personal-admin')).toBe('office');
    expect(mapCatalogCategory('teams-handoffs')).toBe('office');
  });

  it('falls back to office for unknown categories', () => {
    expect(mapCatalogCategory('mystery-shelf')).toBe('office');
  });
});

describe('deriveConnectors', () => {
  it('maps free-text connectors onto existing Connector keys only', () => {
    expect(deriveConnectors(['Use github and gmail to file issues'])).toEqual(['gmail', 'github']);
    expect(deriveConnectors(['SEOmatic MCP (https://app.seomatic.ai/api/mcp, OAuth)'])).toEqual([]);
  });

  it('ignores connector keys that only appear inside larger words', () => {
    expect(deriveConnectors(['githubology scanner'])).toEqual([]);
  });
});

describe('extractOutboundUrls', () => {
  it('collects and deduplicates http(s) URLs, trimming trailing punctuation', () => {
    expect(
      extractOutboundUrls(['Docs at https://docs.example.com/guide.', 'Same at https://docs.example.com/guide.']),
    ).toEqual(['https://docs.example.com/guide']);
  });

  it('drops malformed URLs', () => {
    expect(extractOutboundUrls(['not http:// at all'])).toEqual([]);
  });
});

describe('hasRoutineMention', () => {
  it('detects explicit routine/schedule wording in any public text', () => {
    expect(hasRoutineMention('Runs a scheduled daily brief at 9am.')).toBe(true);
    expect(hasRoutineMention('配置了定时任务，每天自动整理收件箱')).toBe(true);
    expect(hasRoutineMention('Connects via cron to refresh data.')).toBe(true);
  });

  it('does not infer routines from plain product descriptions', () => {
    expect(hasRoutineMention('Answers questions about your documents.')).toBe(false);
  });
});

describe('buildCandidate', () => {
  it('builds a fully normalized candidate from a valid entry', () => {
    const result = buildCandidate(entry(), CTX);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const candidate = result.candidate;
    expect(candidate.officialUrl).toBe('https://x.ai/bot/AbcDef123456');
    expect(candidate.canonicalKey).toBe('x.ai/bot/AbcDef123456');
    expect(candidate.slug).toBe('sample-bot');
    expect(candidate.authorHandle).toBe('janedoe');
    expect(candidate.authorDisplayName).toBe('Jane');
    expect(candidate.category).toBe('dev');
    expect(candidate.catalogCategory).toBe('coding-shipping');
    expect(candidate.summaryZhProofread).toBe(false);
    expect(candidate.source).toBe('github');
    expect(candidate.sourceRepository).toBe(CTX.sourceRepository);
    expect(candidate.sourceFileSha256).toBe('abc123');
    expect(candidate.retrievedAt).toBe(CTX.retrievedAt);
    expect(candidate.suspectedDuplicate).toBeNull();
    expect(candidate.citation).toBeNull();
    expect(candidate.outboundUrls).toEqual([]);
    expect(candidate.connectorKeys).toEqual([]);
    expect(candidate.catalogReviewed).toBe(false);
  });

  it('derives the entry-level citation with catalog-generated citedAt and self-citation flag', () => {
    const withSource = entry({ source: 'https://x.com/janedoe/status/123' });
    const result = buildCandidate(withSource, CTX);
    if (!result.ok) throw new Error('expected valid candidate');
    expect(result.candidate.citation).toEqual({
      sourceType: 'x',
      sourceUrl: 'https://x.com/janedoe/status/123',
      citerHandle: 'janedoe',
      isSelfCitation: true,
      citedAt: '2026-11-27',
      detectedAt: CTX.retrievedAt,
      collectedVia: 'api',
    });
  });

  it('marks non-author citations as not self-citations', () => {
    const withSource = entry({ source: 'https://github.com/curator/awesome-list' });
    const result = buildCandidate(withSource, CTX);
    if (!result.ok) throw new Error('expected valid candidate');
    expect(result.candidate.citation?.sourceType).toBe('github');
    expect(result.candidate.citation?.citerHandle).toBe('curator');
    expect(result.candidate.citation?.isSelfCitation).toBe(false);
  });

  it('rejects entries whose import URL is not an x.ai bot URL', () => {
    const result = buildCandidate(entry({ import: 'https://example.com/bot/x' }), CTX);
    expect(result).toMatchObject({ ok: false, reason: 'invalid_url' });
  });

  it('rejects entries without a clear name', () => {
    const result = buildCandidate(entry({ name: '.0' }), CTX);
    expect(result).toMatchObject({ ok: false, reason: 'unclear_name' });
  });

  it('rejects entries with insufficient public summaries', () => {
    const result = buildCandidate(entry({ summary: 'too short' }), CTX);
    expect(result).toMatchObject({ ok: false, reason: 'insufficient_summary' });
  });

  it('collects outbound URLs from public metadata but never the official URL itself', () => {
    const rich = entry({
      summary: 'Paired with the dashboard at https://app.example.com/status for live metrics.',
      connectors: ['SEOmatic MCP (https://app.seomatic.ai/api/mcp, OAuth)'],
    });
    const result = buildCandidate(rich, CTX);
    if (!result.ok) throw new Error('expected valid candidate');
    expect(result.candidate.outboundUrls).toEqual(['https://app.example.com/status', 'https://app.seomatic.ai/api/mcp']);
  });

  it('sets hasRoutine only on explicit routine mentions', () => {
    const routine = entry({ summary: 'Runs a scheduled daily brief at 9am for your inbox.' });
    const plain = entry({ summary: 'Answers questions about your documents quickly.' });
    const routineResult = buildCandidate(routine, CTX);
    const plainResult = buildCandidate(plain, CTX);
    if (!routineResult.ok || !plainResult.ok) throw new Error('expected valid candidates');
    expect(routineResult.candidate.hasRoutine).toBe(true);
    expect(plainResult.candidate.hasRoutine).toBe(false);
  });
});

describe('collectCatalog', () => {
  const first = entry({ slug: 'alpha', name: 'Dup Bot', shelf: 'featured' });
  const second = entry({
    slug: 'alpha-2',
    name: 'Dup Bot',
    shelf: 'aka',
    import: 'https://x.ai/bot/SecondUrl12',
  });

  it('excludes suspected duplicates without merging them', () => {
    const { candidates, excluded, stats } = collectCatalog([first, second], CTX);
    expect(candidates.map((candidate) => candidate.catalogSlug)).toEqual(['alpha']);
    expect(excluded).toHaveLength(1);
    expect(excluded[0]).toMatchObject({ catalogSlug: 'alpha-2', reason: 'suspected_duplicate' });
    expect(stats.suspectedDuplicate).toBe(1);
    expect(stats.nameAuthorDuplicateGroups).toBe(1);
  });

  it('prefers the higher-priority shelf as the canonical entry regardless of order', () => {
    const reversed = collectCatalog([second, first], CTX);
    expect(reversed.candidates.map((candidate) => candidate.catalogSlug)).toEqual(['alpha']);
  });

  it('keeps same-name bots by different authors', () => {
    const other = entry({
      slug: 'beta',
      name: 'Dup Bot',
      author: { name: 'Bob', url: 'https://x.com/bobbuilds' },
      import: 'https://x.ai/bot/ThirdUrl456',
    });
    const { candidates, excluded, stats } = collectCatalog([first, other], CTX);
    expect(candidates).toHaveLength(2);
    expect(excluded).toHaveLength(0);
    expect(stats.suspectedDuplicate).toBe(0);
  });

  it('assigns an entry-level citation only to the first candidate using that source URL', () => {
    const a = entry({ slug: 'one', source: 'https://x.com/curator/status/9' });
    const b = entry({
      slug: 'two',
      name: 'Second Bot',
      import: 'https://x.ai/bot/OtherUrl1234',
      source: 'https://x.com/curator/status/9',
    });
    const { candidates, stats } = collectCatalog([a, b], CTX);
    expect(candidates.find((candidate) => candidate.catalogSlug === 'one')?.citation).not.toBeNull();
    expect(candidates.find((candidate) => candidate.catalogSlug === 'two')?.citation).toBeNull();
    expect(stats.sharedSourceUrlSkipped).toBe(1);
  });

  it('counts exclusions per reason and keeps them out of the candidate list', () => {
    const bad = entry({ slug: 'bad-url', import: 'https://example.com/nope' });
    const unclear = entry({ slug: 'unclear', name: 'x', import: 'https://x.ai/bot/UnclearBot1' });
    const thin = entry({ slug: 'thin', summary: 'tiny' });
    const { candidates, excluded, stats } = collectCatalog([bad, unclear, thin], CTX);
    expect(candidates).toHaveLength(0);
    expect(excluded.map((item) => item.reason)).toEqual([
      'invalid_url',
      'unclear_name',
      'insufficient_summary',
    ]);
    expect(stats.excludedByReason).toEqual({
      invalid_url: 1,
      unclear_name: 1,
      insufficient_summary: 1,
      suspected_duplicate: 0,
    });
  });
});
