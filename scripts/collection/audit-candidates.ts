/**
 * Phase B — run the existing runRulePreflight over every collected candidate
 * (public metadata only) and map risk → safety level. Batched with checkpoint.
 *
 * Usage: pnpm exec tsx scripts/collection/audit-candidates.ts <collection.json> <outDir>
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { runCandidateAudit } from '../../src/lib/audit/preflight-map';
import type { CatalogCandidate } from '../../src/lib/adapters/catalog';

const BATCH_SIZE = 100;

export interface AuditRecord {
  catalogSlug: string;
  name: string;
  officialUrl: string;
  canonicalKey: string;
  risk: string;
  safetyLevel: 'red' | 'yellow' | 'gray';
  ruleHits: Array<{ rule_id: string; evidence_en: string; evidence_zh: string }>;
  auditMode: 'auto';
  subTags: string[];
  zhProofread: false;
  scannedAt: string;
}

interface AuditCheckpoint {
  phase: 'auditing' | 'done';
  nextIndex: number;
  batchIndex: number;
  results: AuditRecord[];
  updatedAt: string;
}

interface FinalAudit {
  generatedAt: string;
  inputPolicy: {
    textSources: string[];
    connectorsSource: string;
    outboundUrlsSource: string;
    allowedDomains: string[];
    allowedDomainsRationale: string;
    forbiddenInputs: string[];
    note: string;
  };
  riskMapping: Record<string, string>;
  stats: {
    audited: number;
    riskDist: Record<string, number>;
    safetyDist: Record<string, number>;
    ruleIdHits: Record<string, number>;
  };
  collectionSource: { file: string; sourceRepository: string; fileSha256: string; retrievedAt: string };
  results: AuditRecord[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function atomicWrite(path: string, data: string): void {
  const temp = `${path}.tmp`;
  writeFileSync(temp, data, 'utf8');
  renameSync(temp, path);
}

async function main(): Promise<void> {
  const [collectionPathArg, outDirArg] = process.argv.slice(2);
  if (!collectionPathArg || !outDirArg) {
    throw new Error('Usage: pnpm exec tsx scripts/collection/audit-candidates.ts <collection.json> <outDir>');
  }
  const collectionPath = resolve(collectionPathArg);
  const outDir = resolve(outDirArg);
  mkdirSync(outDir, { recursive: true });

  const collection: unknown = JSON.parse(readFileSync(collectionPath, 'utf8'));
  if (!isRecord(collection) || !Array.isArray(collection.candidates)) {
    throw new Error('collection file must contain a candidates array');
  }
  const candidates = collection.candidates as unknown as CatalogCandidate[];
  const source = collection.source as unknown as { repository: string; fileSha256: string; retrievedAt: string };

  const checkpointPath = resolve(outDir, 'bot-audit-checkpoint.json');
  let checkpoint: AuditCheckpoint;
  if (existsSync(checkpointPath)) {
    const parsed: unknown = JSON.parse(readFileSync(checkpointPath, 'utf8'));
    if (!isRecord(parsed) || parsed.phase !== 'auditing') throw new Error('invalid audit checkpoint');
    checkpoint = parsed as unknown as AuditCheckpoint;
  } else {
    checkpoint = { phase: 'auditing', nextIndex: 0, batchIndex: 0, results: [], updatedAt: new Date().toISOString() };
  }

  console.log(`candidates: ${candidates.length}; resuming at ${checkpoint.nextIndex}`);

  while (checkpoint.nextIndex < candidates.length) {
    const scannedAt = new Date().toISOString();
    const end = Math.min(checkpoint.nextIndex + BATCH_SIZE, candidates.length);
    for (let index = checkpoint.nextIndex; index < end; index += 1) {
      const candidate = candidates[index];
      const audit = runCandidateAudit({
        summaryEn: candidate.summaryEn,
        summaryZh: candidate.summaryZh,
        connectorKeys: candidate.connectorKeys,
        outboundUrls: candidate.outboundUrls,
      });
      checkpoint.results.push({
        catalogSlug: candidate.catalogSlug,
        name: candidate.name,
        officialUrl: candidate.officialUrl,
        canonicalKey: candidate.canonicalKey,
        risk: audit.risk,
        safetyLevel: audit.safetyLevel,
        ruleHits: audit.ruleHits,
        auditMode: 'auto',
        subTags: [],
        zhProofread: false,
        scannedAt,
      });
    }
    checkpoint.nextIndex = end;
    checkpoint.batchIndex += 1;
    checkpoint.updatedAt = new Date().toISOString();
    atomicWrite(checkpointPath, JSON.stringify(checkpoint));
    console.log(`audit batch ${checkpoint.batchIndex}: ${end}/${candidates.length}`);
  }

  const riskDist: Record<string, number> = { high: 0, medium: 0, insufficient: 0, low: 0 };
  const safetyDist: Record<string, number> = { red: 0, yellow: 0, gray: 0 };
  const ruleIdHits: Record<string, number> = {};
  for (const record of checkpoint.results) {
    riskDist[record.risk] = (riskDist[record.risk] ?? 0) + 1;
    safetyDist[record.safetyLevel] = (safetyDist[record.safetyLevel] ?? 0) + 1;
    for (const hit of record.ruleHits) {
      ruleIdHits[hit.rule_id] = (ruleIdHits[hit.rule_id] ?? 0) + 1;
    }
  }

  const final: FinalAudit = {
    generatedAt: new Date().toISOString(),
    inputPolicy: {
      textSources: ['candidate.summaryEn (public catalog summary)', 'candidate.summaryZh (public catalog summary)'],
      connectorsSource: 'candidate.connectorKeys — only keys mapped from the catalog connectors field onto seeded Connector keys',
      outboundUrlsSource: 'candidate.outboundUrls — URLs embedded in public summary/summary_zh/connectors/demo fields, excluding the official x.ai URL',
      allowedDomains: ['x.ai', 'x.com', 'github.com'],
      allowedDomainsRationale:
        'Only the provenance domains used during collection are trusted; any other outbound URL in public metadata is R-01 evidence until a human confirms it.',
      forbiddenInputs: [
        'prompt originals',
        'SKILL.md originals',
        'configuration originals',
        'login-required content',
        'guesses based on name or author',
      ],
      note:
        'Preflight is an automated initial screen on public metadata only. low risk means no existing Phase-1 rule matched — never green. Human review still required.',
    },
    riskMapping: { high: 'red', medium: 'yellow', insufficient: 'gray', low: 'gray (never green)' },
    stats: {
      audited: checkpoint.results.length,
      riskDist,
      safetyDist,
      ruleIdHits,
    },
    collectionSource: {
      file: collectionPath,
      sourceRepository: source.repository,
      fileSha256: source.fileSha256,
      retrievedAt: source.retrievedAt,
    },
    results: checkpoint.results,
  };

  const finalPath = resolve(outDir, 'bot-preflight-all-2026-11-28.json');
  atomicWrite(finalPath, JSON.stringify(final, null, 2));
  console.log(JSON.stringify({ finalFile: finalPath, ...final.stats }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
