import { createHash } from 'node:crypto';

import { isDirectXaiBotUrl } from '../direct-xai-url';
import type { CatalogCandidate } from './catalog';

/**
 * Pure planning for the catalog → database import (九: post-approval import
 * requirements). Deterministic IDs and content hashes make the import
 * idempotent; slugs never use the reserved demo- namespace; content hashes
 * cover only the public summary and audit inputs — never prompt originals.
 */

export interface ImportPlanContext {
  runId: string;
  importedAt: string;
}

export interface ImportCitation {
  sourceType: 'x' | 'github' | 'blog';
  sourceUrl: string;
  citerHandle: string;
  isSelfCitation: boolean;
  isTeamCitation: false;
  citedAt: string;
  detectedAt: string;
  collectedVia: 'api';
}

export interface ImportRecord {
  botId: string;
  versionId: string;
  reportId: string;
  slug: string;
  name: string;
  officialUrl: string;
  canonicalKey: string;
  summaryEn: string;
  summaryZh: string | null;
  summaryZhProofread: false;
  authorHandle: string | null;
  authorGithub: string | null;
  hasRoutine: boolean;
  source: 'github';
  connectorKeys: string[];
  categoryKey: string;
  contentHash: string;
  rawStorageKey: null;
  safetyLevel: 'red' | 'yellow' | 'gray';
  ruleHits: Array<{ rule_id: string; evidence_en: string; evidence_zh: string }>;
  auditMode: 'auto';
  zhProofread: false;
  subTags: string[];
  scannedAt: string;
  citation: ImportCitation | null;
}

export interface AuditRecordLike {
  canonicalKey: string;
  safetyLevel: string;
  ruleHits: Array<{ rule_id: string; evidence_en: string; evidence_zh: string }>;
  scannedAt: string;
}

export interface SlugResolution {
  slug: string;
  renamed: boolean;
  reason: 'demo_namespace_reserved' | 'slug_conflict' | null;
}

/** Deterministic, prefixed DB id derived from the bot's canonical key. */
export function stableId(prefix: string, canonicalKey: string): string {
  const digest = createHash('sha256').update(canonicalKey).digest('hex').slice(0, 20);
  return `${prefix}-${digest}`;
}

export interface ContentHashInput {
  canonicalKey: string;
  summaryEn: string;
  summaryZh: string | null;
  ruleHits: ReadonlyArray<{ rule_id: string; evidence_en: string; evidence_zh: string }>;
  connectorKeys: readonly string[];
  outboundUrls: readonly string[];
}

/** sha256 over stable JSON of the public summary and the audit inputs only. */
export function computeContentHash(input: ContentHashInput): string {
  const payload = JSON.stringify({
    canonicalKey: input.canonicalKey,
    summaryEn: input.summaryEn,
    summaryZh: input.summaryZh,
    ruleHits: input.ruleHits,
    connectorKeys: input.connectorKeys,
    outboundUrls: input.outboundUrls,
  });
  return createHash('sha256').update(payload).digest('hex');
}

export function resolveSlug(candidate: CatalogCandidate, takenSlugs: ReadonlySet<string>): SlugResolution {
  if (!candidate.slug.startsWith('demo-') && !takenSlugs.has(candidate.slug)) {
    return { slug: candidate.slug, renamed: false, reason: null };
  }
  if (candidate.slug.startsWith('demo-')) {
    const renamed = `${candidate.slug.slice('demo-'.length)}-catalog`;
    if (renamed && !takenSlugs.has(renamed)) {
      return { slug: renamed, renamed: true, reason: 'demo_namespace_reserved' };
    }
  }
  const suffix = createHash('sha256').update(candidate.canonicalKey).digest('hex').slice(0, 6);
  return { slug: `${candidate.slug}-${suffix}`, renamed: true, reason: 'slug_conflict' };
}

export function buildImportRecords(
  candidates: readonly CatalogCandidate[],
  audits: readonly AuditRecordLike[],
  ctx: ImportPlanContext,
): { records: ImportRecord[]; slugRenames: Array<{ catalogSlug: string; slug: string; reason: string }> } {
  const auditByCanonicalKey = new Map(audits.map((audit) => [audit.canonicalKey, audit]));
  const takenSlugs = new Set<string>();
  const slugRenames: Array<{ catalogSlug: string; slug: string; reason: string }> = [];
  const records: ImportRecord[] = [];

  for (const candidate of candidates) {
    if (!isDirectXaiBotUrl(candidate.officialUrl)) {
      throw new Error(`invalid officialUrl for ${candidate.canonicalKey}`);
    }
    const audit = auditByCanonicalKey.get(candidate.canonicalKey);
    if (!audit) {
      throw new Error(`missing audit record for ${candidate.canonicalKey}`);
    }
    const slugResolution = resolveSlug(candidate, takenSlugs);
    takenSlugs.add(slugResolution.slug);
    if (slugResolution.renamed) {
      slugRenames.push({
        catalogSlug: candidate.catalogSlug,
        slug: slugResolution.slug,
        reason: slugResolution.reason ?? 'unknown',
      });
    }
    const citation: ImportCitation | null = candidate.citation
      ? {
          sourceType: candidate.citation.sourceType,
          sourceUrl: candidate.citation.sourceUrl,
          citerHandle: candidate.citation.citerHandle,
          isSelfCitation: candidate.citation.isSelfCitation,
          isTeamCitation: false,
          citedAt: candidate.citation.citedAt,
          detectedAt: ctx.importedAt,
          collectedVia: 'api',
        }
      : null;
    records.push({
      botId: stableId('bot', candidate.canonicalKey),
      versionId: stableId('botver', candidate.canonicalKey),
      reportId: stableId('botrep', candidate.canonicalKey),
      slug: slugResolution.slug,
      name: candidate.name,
      officialUrl: candidate.officialUrl,
      canonicalKey: candidate.canonicalKey,
      summaryEn: candidate.summaryEn,
      summaryZh: candidate.summaryZh,
      summaryZhProofread: false,
      authorHandle: candidate.authorHandle,
      authorGithub: candidate.authorGithub,
      hasRoutine: candidate.hasRoutine,
      source: 'github',
      connectorKeys: [...candidate.connectorKeys],
      categoryKey: candidate.category,
      contentHash: computeContentHash({
        canonicalKey: candidate.canonicalKey,
        summaryEn: candidate.summaryEn,
        summaryZh: candidate.summaryZh,
        ruleHits: audit.ruleHits,
        connectorKeys: candidate.connectorKeys,
        outboundUrls: candidate.outboundUrls,
      }),
      rawStorageKey: null,
      safetyLevel: audit.safetyLevel as ImportRecord['safetyLevel'],
      ruleHits: audit.ruleHits,
      auditMode: 'auto',
      zhProofread: false,
      subTags: [],
      scannedAt: audit.scannedAt,
      citation,
    });
  }

  return { records, slugRenames };
}
