import { normalizeBotUrl } from '../normalize';

/**
 * GitHub catalog collection adapter (AGENTS.md §3: all X / GitHub collection
 * goes through src/lib/adapters/). Turns catalog entries into BotHot
 * candidates using public metadata only — no prompt/config originals, no
 * inferred fields. Every kept field is traceable to the source entry.
 */

export const X_SHARE_URL_PATTERN = /^https:\/\/x\.ai\/bot\/[A-Za-z0-9_-]+$/;

/** Provenance domains the collection itself is allowed to rely on. */
export const CATALOG_PROVENANCE_DOMAINS = ['x.ai', 'x.com', 'github.com'] as const;

/** Connector keys must match the seeded Connector rows (prisma/seed.ts). */
export const CONNECTOR_KEYS = [
  'gmail',
  'email_read',
  'notion',
  'github',
  'figma',
  'google_sheets',
  'google_drive',
  'google_calendar',
  'slack',
  'discord',
  'x_post',
  'webhook',
  'http_request',
  'stripe',
  'coinbase',
  'robinhood',
  'plaid',
  'cloud_exec',
  'file_write',
  'search_web',
] as const;

export type ConnectorKey = (typeof CONNECTOR_KEYS)[number];
export type BotHotCategoryKey = 'dev' | 'creator' | 'research' | 'office';

/**
 * Catalog category → BotHot category. Reuses the mapping already applied by
 * prisma/demo-bots.json (existing project decision, not invented here).
 */
export const CATALOG_CATEGORY_MAP: Record<string, BotHotCategoryKey> = {
  'coding-shipping': 'dev',
  'content-publishing': 'creator',
  'customer-sales': 'office',
  'finance-ops': 'office',
  'inbox-calendar': 'office',
  'personal-admin': 'office',
  'research-briefings': 'research',
  'teams-handoffs': 'office',
};

/** Shelf is editorial navigation (README); priority only elects a canonical duplicate. */
const SHELF_PRIORITY: Record<string, number> = {
  featured: 0,
  'studio-door': 1,
  solid: 2,
  raw: 3,
  aka: 4,
};

const JUNK_NAME_EXACT = new Set([
  'test',
  'testing',
  'untitled',
  'demo',
  'sample',
  'example',
  'new bot',
  'my bot',
  'bot',
  'unknown',
  'none',
  'null',
  'undefined',
  'asdf',
  'qwerty',
  'temp',
  'tmp',
  'draft',
  'wip',
  'placeholder',
]);

const RESERVED_X_PATHS = new Set([
  'i',
  'intent',
  'home',
  'search',
  'explore',
  'notifications',
  'messages',
  'settings',
  'compose',
  'hashtag',
]);

const OUTBOUND_URL_PATTERN = /https?:\/\/[^\s<>"']+/gi;
const ROUTINE_PATTERN = /\b(?:routines?|cron|schedul\w+)\b|定时|例行|每天自动|每日自动/i;

export interface RawCatalogEntry {
  slug?: string;
  name?: string;
  author?: { name?: string; url?: string };
  summary?: string;
  summary_zh?: string;
  import?: string;
  category?: string;
  tags?: string[];
  license?: string;
  verified?: boolean;
  updated?: string;
  source?: string;
  shelf?: string;
  related?: unknown;
  demo?: unknown;
  connectors?: string[];
  mcp_custom?: boolean;
  first_safe_task?: string;
  approval_boundary?: string;
  [key: string]: unknown;
}

export interface CatalogCollectionContext {
  sourceRepository: string;
  sourceFile: string;
  sourceFileSha256: string;
  catalogGeneratedAt: string;
  retrievedAt: string;
}

export interface DerivedCitation {
  sourceType: 'x' | 'github' | 'blog';
  sourceUrl: string;
  citerHandle: string;
  isSelfCitation: boolean;
  /** The date the source snapshot documents the citation as existing. */
  citedAt: string;
  detectedAt: string;
  collectedVia: 'api';
}

export interface CatalogCandidate {
  slug: string;
  name: string;
  officialUrl: string;
  canonicalKey: string;
  authorHandle: string | null;
  authorDisplayName: string | null;
  authorUrl: string | null;
  authorGithub: string | null;
  category: BotHotCategoryKey;
  catalogCategory: string | null;
  summaryEn: string;
  summaryZh: string | null;
  summaryZhProofread: boolean;
  source: 'github';
  catalogSource: string | null;
  catalogSlug: string;
  catalogShelf: string | null;
  catalogUpdated: string | null;
  license: string | null;
  sourceRepository: string;
  sourceFile: string;
  sourceFileSha256: string;
  retrievedAt: string;
  tags: string[];
  catalogReviewed: boolean;
  connectorsRaw: string[];
  connectorKeys: ConnectorKey[];
  mcpCustom: boolean;
  hasRoutine: boolean;
  outboundUrls: string[];
  citation: DerivedCitation | null;
  suspectedDuplicate: null | { duplicateOfSlug: string; evidence: string };
}

export type ExclusionReason =
  | 'invalid_url'
  | 'unclear_name'
  | 'insufficient_summary'
  | 'suspected_duplicate';

export interface ExcludedCandidate {
  catalogSlug: string;
  name: string | null;
  officialUrl: string | null;
  catalogShelf: string | null;
  authorHandle: string | null;
  reason: ExclusionReason;
  detail: string;
}

export interface CollectionStats {
  totalEntries: number;
  included: number;
  excludedByReason: Record<ExclusionReason, number>;
  suspectedDuplicate: number;
  nameAuthorDuplicateGroups: number;
  sharedSourceUrlSkipped: number;
  perCatalogCategory: Record<string, number>;
  perCatalogShelf: Record<string, number>;
}

export function extractXHandle(url: string | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'x.com' && host !== 'twitter.com') return null;
  const segment = parsed.pathname.split('/')[1]?.replace(/^@/, '').trim();
  if (!segment || RESERVED_X_PATHS.has(segment.toLowerCase())) return null;
  return segment || null;
}

export function extractGithubOwner(url: string | undefined): string | null {
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.hostname.toLowerCase().replace(/^www\./, '') !== 'github.com') return null;
  const segment = parsed.pathname.split('/')[1]?.trim();
  return segment || null;
}

export function hasClearName(name: string | undefined): boolean {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return false;
  if (JUNK_NAME_EXACT.has(trimmed.toLowerCase())) return false;
  const letters = trimmed.match(/\p{L}/gu) ?? [];
  return letters.length >= 2;
}

export function hasSufficientSummary(summary: string | undefined): boolean {
  return (summary ?? '').trim().length >= 20;
}

export function mapCatalogCategory(category: string | undefined): BotHotCategoryKey {
  return CATALOG_CATEGORY_MAP[category ?? ''] ?? 'office';
}

export function deriveConnectors(texts: readonly string[]): ConnectorKey[] {
  const haystack = texts.join('\n').toLowerCase();
  const found = new Set<string>();
  for (const key of CONNECTOR_KEYS) {
    const pattern = new RegExp(`\\b${key.replace(/_/g, '[-_ ]?')}\\b`);
    if (pattern.test(haystack)) found.add(key);
  }
  return CONNECTOR_KEYS.filter((key) => found.has(key));
}

export function extractOutboundUrls(texts: readonly (string | undefined)[]): string[] {
  const urls = new Set<string>();
  for (const text of texts) {
    if (!text) continue;
    for (const match of text.matchAll(OUTBOUND_URL_PATTERN)) {
      urls.add(match[0].replace(/[.,;:!?)\]}'"]+$/, ''));
    }
  }
  return [...urls];
}

export function hasRoutineMention(...texts: ReadonlyArray<string | undefined>): boolean {
  return texts.some((text) => typeof text === 'string' && ROUTINE_PATTERN.test(text));
}

function deriveCitation(
  entry: RawCatalogEntry,
  authorHandle: string | null,
  authorGithub: string | null,
  ctx: CatalogCollectionContext,
): DerivedCitation | null {
  const sourceUrl = entry.source?.trim();
  if (!sourceUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(sourceUrl);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const segment = parsed.pathname.split('/')[1]?.replace(/^@/, '').trim() || null;
  let sourceType: DerivedCitation['sourceType'];
  let citerHandle: string;
  if (host === 'github.com' && segment) {
    sourceType = 'github';
    citerHandle = segment;
  } else if ((host === 'x.com' || host === 'twitter.com') && segment && !RESERVED_X_PATHS.has(segment.toLowerCase())) {
    sourceType = 'x';
    citerHandle = segment;
  } else if (host === 'x.com' || host === 'twitter.com') {
    sourceType = 'x';
    citerHandle = host;
  } else {
    sourceType = 'blog';
    citerHandle = host;
  }
  const isSelf =
    (authorHandle !== null && citerHandle.toLowerCase() === authorHandle.toLowerCase()) ||
    (authorGithub !== null && citerHandle.toLowerCase() === authorGithub.toLowerCase());
  return {
    sourceType,
    sourceUrl,
    citerHandle,
    isSelfCitation: isSelf,
    citedAt: ctx.catalogGeneratedAt,
    detectedAt: ctx.retrievedAt,
    collectedVia: 'api',
  };
}

export type BuildCandidateResult =
  | { ok: true; candidate: CatalogCandidate }
  | { ok: false; reason: Exclude<ExclusionReason, 'suspected_duplicate'>; detail: string; entry: RawCatalogEntry };

export function buildCandidate(
  entry: RawCatalogEntry,
  ctx: CatalogCollectionContext,
): BuildCandidateResult {
  const importUrl = typeof entry.import === 'string' ? entry.import.trim() : '';
  if (!X_SHARE_URL_PATTERN.test(importUrl)) {
    return { ok: false, reason: 'invalid_url', detail: `import URL ${importUrl || '(missing)'} is not an x.ai bot share URL`, entry };
  }
  if (!hasClearName(entry.name)) {
    return { ok: false, reason: 'unclear_name', detail: `name ${JSON.stringify(entry.name ?? '')} is not a clear name (needs >= 2 unicode letters)`, entry };
  }
  if (!hasSufficientSummary(entry.summary)) {
    return { ok: false, reason: 'insufficient_summary', detail: `public summary ${(entry.summary ?? '').trim().length} chars < 20`, entry };
  }

  const normalized = normalizeBotUrl(importUrl);
  const authorHandle = extractXHandle(entry.author?.url);
  const authorGithub = extractGithubOwner(entry.author?.url);
  const connectorsRaw = Array.isArray(entry.connectors) ? entry.connectors.filter((c): c is string => typeof c === 'string') : [];
  const summaryEn = (entry.summary ?? '').trim();
  const summaryZh = (entry.summary_zh ?? '').trim() || null;
  const demoUrl = typeof entry.demo === 'string' ? entry.demo : undefined;
  const outboundUrls = extractOutboundUrls([
    summaryEn,
    summaryZh ?? undefined,
    ...connectorsRaw,
    demoUrl,
  ]).filter((url) => url !== normalized.officialUrl);

  return {
    ok: true,
    candidate: {
      slug: entry.slug ?? '',
      name: (entry.name ?? '').trim(),
      officialUrl: normalized.officialUrl,
      canonicalKey: normalized.canonicalKey,
      authorHandle,
      authorDisplayName: entry.author?.name?.trim() || null,
      authorUrl: entry.author?.url?.trim() || null,
      authorGithub,
      category: mapCatalogCategory(entry.category),
      catalogCategory: entry.category ?? null,
      summaryEn,
      summaryZh,
      summaryZhProofread: false,
      source: 'github',
      catalogSource: entry.source?.trim() || null,
      catalogSlug: entry.slug ?? '',
      catalogShelf: entry.shelf ?? null,
      catalogUpdated: entry.updated ?? null,
      license: entry.license ?? null,
      sourceRepository: ctx.sourceRepository,
      sourceFile: ctx.sourceFile,
      sourceFileSha256: ctx.sourceFileSha256,
      retrievedAt: ctx.retrievedAt,
      tags: Array.isArray(entry.tags) ? entry.tags.filter((t): t is string => typeof t === 'string') : [],
      catalogReviewed: entry.verified === true,
      connectorsRaw,
      connectorKeys: deriveConnectors(connectorsRaw),
      mcpCustom: entry.mcp_custom === true,
      hasRoutine: hasRoutineMention(summaryEn, summaryZh ?? undefined, ...connectorsRaw, demoUrl),
      outboundUrls,
      citation: deriveCitation(entry, authorHandle, authorGithub, ctx),
      suspectedDuplicate: null,
    },
  };
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function dedupeGroupKey(candidate: CatalogCandidate): string {
  const identity = candidate.authorHandle ?? candidate.authorGithub ?? 'nohandle';
  return `${normalizeName(candidate.name)}::${identity.toLowerCase()}`;
}

export interface CollectCatalogResult {
  candidates: CatalogCandidate[];
  excluded: ExcludedCandidate[];
  stats: CollectionStats;
}

export function collectCatalog(
  entries: readonly RawCatalogEntry[],
  ctx: CatalogCollectionContext,
): CollectCatalogResult {
  const candidates: CatalogCandidate[] = [];
  const excluded: ExcludedCandidate[] = [];

  for (const entry of entries) {
    const result = buildCandidate(entry, ctx);
    if (result.ok) {
      candidates.push(result.candidate);
    } else {
      excluded.push({
        catalogSlug: entry.slug ?? '',
        name: entry.name?.trim() || null,
        officialUrl: X_SHARE_URL_PATTERN.test(entry.import ?? '') ? (entry.import as string) : null,
        catalogShelf: entry.shelf ?? null,
        authorHandle: extractXHandle(entry.author?.url),
        reason: result.reason,
        detail: result.detail,
      });
    }
  }

  // Name + same-author collisions (执行清单 §6: 名称和作者一致 → 疑似重复).
  // Never merge: elect a canonical entry, mark the rest suspected duplicates.
  const groups = new Map<string, CatalogCandidate[]>();
  for (const candidate of candidates) {
    const key = dedupeGroupKey(candidate);
    const group = groups.get(key) ?? [];
    group.push(candidate);
    groups.set(key, group);
  }
  const duplicateExcluded: ExcludedCandidate[] = [];
  const duplicateSlugs = new Set<string>();
  let duplicateGroups = 0;

  for (const group of groups.values()) {
    if (group.length < 2) continue;
    duplicateGroups += 1;
    const sorted = [...group].sort(
      (a, b) =>
        (SHELF_PRIORITY[a.catalogShelf ?? ''] ?? 5) - (SHELF_PRIORITY[b.catalogShelf ?? ''] ?? 5) ||
        candidates.indexOf(a) - candidates.indexOf(b),
    );
    const canonical = sorted[0];
    for (const other of sorted.slice(1)) {
      duplicateSlugs.add(other.slug);
      duplicateExcluded.push({
        catalogSlug: other.slug,
        name: other.name,
        officialUrl: other.officialUrl,
        catalogShelf: other.catalogShelf,
        authorHandle: other.authorHandle,
        reason: 'suspected_duplicate',
        detail: `same name and author as canonical catalog entry ${canonical.slug} but different share URL (${other.officialUrl}); awaiting human judgment`,
      });
    }
  }
  const finalCandidates = candidates.filter((candidate) => !duplicateSlugs.has(candidate.slug));

  // Entry-level citation (七.7): only real entry-level public URLs become
  // CitationSignals; source URLs are unique in the DB, so first candidate wins.
  const usedSourceUrls = new Set<string>();
  let sharedSourceUrlSkipped = 0;
  for (const candidate of finalCandidates) {
    if (!candidate.citation) continue;
    if (usedSourceUrls.has(candidate.citation.sourceUrl)) {
      candidate.citation = null;
      sharedSourceUrlSkipped += 1;
      continue;
    }
    usedSourceUrls.add(candidate.citation.sourceUrl);
  }

  const perCatalogCategory: Record<string, number> = {};
  const perCatalogShelf: Record<string, number> = {};
  for (const candidate of finalCandidates) {
    const categoryKey = candidate.catalogCategory ?? '(none)';
    perCatalogCategory[categoryKey] = (perCatalogCategory[categoryKey] ?? 0) + 1;
    const shelfKey = candidate.catalogShelf ?? '(none)';
    perCatalogShelf[shelfKey] = (perCatalogShelf[shelfKey] ?? 0) + 1;
  }

  const excludedByReason: Record<ExclusionReason, number> = {
    invalid_url: 0,
    unclear_name: 0,
    insufficient_summary: 0,
    suspected_duplicate: 0,
  };
  for (const item of [...excluded, ...duplicateExcluded]) {
    excludedByReason[item.reason] += 1;
  }

  return {
    candidates: finalCandidates,
    excluded: [...excluded, ...duplicateExcluded],
    stats: {
      totalEntries: entries.length,
      included: finalCandidates.length,
      excludedByReason,
      suspectedDuplicate: excludedByReason.suspected_duplicate,
      nameAuthorDuplicateGroups: duplicateGroups,
      sharedSourceUrlSkipped,
      perCatalogCategory,
      perCatalogShelf,
    },
  };
}
