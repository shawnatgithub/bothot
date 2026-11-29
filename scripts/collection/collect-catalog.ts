/**
 * Phase A — collect catalog entries into BotHot candidates (batched, with
 * checkpoint for resumability). Read-only over the downloaded catalog file;
 * all output goes under .data/collections/.
 *
 * Usage: pnpm exec tsx scripts/collection/collect-catalog.ts <catalog.json> <outDir>
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  buildCandidate,
  type CatalogCandidate,
  type CatalogCollectionContext,
  type CollectionStats,
  type ExcludedCandidate,
  type RawCatalogEntry,
} from '../../src/lib/adapters/catalog';

const BATCH_SIZE = 100;

interface CollectionCheckpoint {
  phase: 'collecting' | 'finalizing' | 'done';
  nextIndex: number;
  batchIndex: number;
  built: Array<CatalogCandidate | null>;
  preExclusions: ExcludedCandidate[];
  updatedAt: string;
  statsSoFar: { built: number; preExcluded: number };
}

interface FinalCollection {
  generatedAt: string;
  source: {
    repository: string;
    branch: string;
    file: string;
    fileSha256: string;
    catalogGeneratedAt: string;
    retrievedAt: string;
    license: string;
    fetchMode: 'static repository file via raw.githubusercontent.com (no login, no scraping)';
  };
  policy: {
    minimumConditions: string[];
    dedupe: string[];
    auditNote: string;
  };
  stats: CollectionStats & { preExcluded: number };
  candidates: CatalogCandidate[];
  excluded: ExcludedCandidate[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function atomicWrite(path: string, data: string): void {
  const temp = `${path}.tmp`;
  writeFileSync(temp, data, 'utf8');
  renameSync(temp, path);
}

function loadCheckpoint(path: string): CollectionCheckpoint | null {
  if (!existsSync(path)) return null;
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isRecord(parsed) || parsed.phase !== 'collecting') return null;
  return parsed as unknown as CollectionCheckpoint;
}

function summarize(built: CatalogCandidate[]): Record<string, number> {
  const perShelf: Record<string, number> = {};
  for (const candidate of built) {
    const key = candidate.catalogShelf ?? '(none)';
    perShelf[key] = (perShelf[key] ?? 0) + 1;
  }
  return perShelf;
}

async function main(): Promise<void> {
  const [catalogPathArg, outDirArg] = process.argv.slice(2);
  if (!catalogPathArg || !outDirArg) {
    throw new Error('Usage: pnpm exec tsx scripts/collection/collect-catalog.ts <catalog.json> <outDir>');
  }
  const catalogPath = resolve(catalogPathArg);
  const outDir = resolve(outDirArg);
  mkdirSync(outDir, { recursive: true });

  const raw: unknown = JSON.parse(readFileSync(catalogPath, 'utf8'));
  if (!isRecord(raw) || !Array.isArray(raw.entries)) {
    throw new Error('catalog.json must contain an entries array');
  }
  const entries = raw.entries.filter(isRecord) as unknown as RawCatalogEntry[];
  const catalogGeneratedAt = typeof raw.generated === 'string' ? raw.generated : '';
  const sourceUrl = typeof raw.source === 'string' ? raw.source : '';
  if (!catalogGeneratedAt || !sourceUrl) {
    throw new Error('catalog.json must contain generated and source fields');
  }

  const checkpointPath = resolve(outDir, 'bot-catalog-checkpoint.json');
  const fileSha256 = createHash('sha256').update(readFileSync(catalogPath)).digest('hex');
  const retrievedAt = new Date().toISOString();

  const ctx: CatalogCollectionContext = {
    sourceRepository: sourceUrl,
    sourceFile: 'catalog.json',
    sourceFileSha256: fileSha256,
    catalogGeneratedAt,
    retrievedAt,
  };

  let checkpoint = loadCheckpoint(checkpointPath);
  if (!checkpoint) {
    checkpoint = {
      phase: 'collecting',
      nextIndex: 0,
      batchIndex: 0,
      built: entries.map(() => null),
      preExclusions: [],
      updatedAt: retrievedAt,
      statsSoFar: { built: 0, preExcluded: 0 },
    };
  }

  console.log(`catalog entries: ${entries.length}; sha256: ${fileSha256.slice(0, 16)}…; resumed at ${checkpoint.nextIndex}`);

  while (checkpoint.nextIndex < entries.length) {
    const end = Math.min(checkpoint.nextIndex + BATCH_SIZE, entries.length);
    for (let index = checkpoint.nextIndex; index < end; index += 1) {
      const result = buildCandidate(entries[index], ctx);
      if (result.ok) {
        checkpoint.built[index] = result.candidate;
        checkpoint.statsSoFar.built += 1;
      } else {
        checkpoint.built[index] = null;
        checkpoint.preExclusions.push({
          catalogSlug: entries[index].slug ?? '',
          name: entries[index].name?.trim() || null,
          officialUrl: typeof entries[index].import === 'string' ? entries[index].import : null,
          catalogShelf: entries[index].shelf ?? null,
          authorHandle: null,
          reason: result.reason,
          detail: result.detail,
        });
        checkpoint.statsSoFar.preExcluded += 1;
      }
    }
    checkpoint.nextIndex = end;
    checkpoint.batchIndex += 1;
    checkpoint.updatedAt = new Date().toISOString();
    atomicWrite(checkpointPath, JSON.stringify(checkpoint));
    console.log(`batch ${checkpoint.batchIndex}: processed ${end}/${entries.length}`);
  }

  // Finalize: dedupe marking + citation first-wins + stats (global pass).
  const built = checkpoint.built.filter((candidate): candidate is CatalogCandidate => candidate !== null);
  const { collectCatalog } = await import('../../src/lib/adapters/catalog');
  const finalized = collectCatalog(
    entries.filter((entry, index) => checkpoint.built[index] !== null),
    ctx,
  );

  // Merge the build-phase exclusions back in: collectCatalog only sees the
  // entries that passed buildCandidate, so its stats under-count the total.
  const excludedByReason: Record<string, number> = {
    invalid_url: 0,
    unclear_name: 0,
    insufficient_summary: 0,
    suspected_duplicate: 0,
  };
  for (const item of [...checkpoint.preExclusions, ...finalized.excluded]) {
    excludedByReason[item.reason] = (excludedByReason[item.reason] ?? 0) + 1;
  }

  const final: FinalCollection = {
    generatedAt: new Date().toISOString(),
    source: {
      repository: sourceUrl,
      branch: 'main',
      file: 'catalog.json',
      fileSha256,
      catalogGeneratedAt,
      retrievedAt,
      license: 'CC0-1.0 (catalog) / MIT (repo scripts); per-entry license recorded on candidates',
      fetchMode: 'static repository file via raw.githubusercontent.com (no login, no scraping)',
    },
    policy: {
      minimumConditions: [
        'officialUrl must be https://x.ai/bot/{id} (normalized via src/lib/normalize.ts normalizeBotUrl)',
        'clear name (>= 2 unicode letters, not a known junk placeholder)',
        'public summary >= 20 chars (enough for a one-sentence English summary)',
        'no test/shell/duplicate/junk signals detectable from public metadata',
        'source repository + source entry recorded for every candidate',
      ],
      dedupe: [
        'normalizeBotUrl on every import URL; canonicalKey + officialUrl both unique in this catalog',
        'same name + same author with different URLs are NOT merged; non-canonical entries are marked suspected_duplicate and excluded pending human judgment',
        'canonical preference: featured > studio-door > solid > raw > aka, then catalog order',
        'catalog shelf (aka/raw/featured/studio-door) is editorial navigation per upstream README, not a duplicate marker',
      ],
      auditNote:
        'preflight is an automated initial screen on public metadata only; low risk means no existing rule matched, never green. Human review still required.',
    },
    stats: {
      ...finalized.stats,
      totalEntries: entries.length,
      excludedByReason,
      preExcluded: checkpoint.statsSoFar.preExcluded,
    },
    candidates: finalized.candidates,
    excluded: [...checkpoint.preExclusions, ...finalized.excluded],
  };

  const finalPath = resolve(outDir, 'bot-catalog-all-2026-11-28.json');
  atomicWrite(finalPath, JSON.stringify(final, null, 2));
  console.log(
    JSON.stringify(
      {
        finalFile: finalPath,
        totalEntries: final.stats.totalEntries,
        included: final.stats.included,
        excludedByReason: final.stats.excludedByReason,
        nameAuthorDuplicateGroups: final.stats.nameAuthorDuplicateGroups,
        sharedSourceUrlSkipped: final.stats.sharedSourceUrlSkipped,
        perCatalogShelf: summarize(finalized.candidates),
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
