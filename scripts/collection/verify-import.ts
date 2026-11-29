/**
 * Phase D — post-import acceptance (§十). DB reconciliation + public API +
 * page checks. Read-only.
 *
 * Usage: pnpm exec tsx scripts/collection/verify-import.ts <manifest.json> [baseUrl]
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';

import { PrismaClient } from '../../src/generated/prisma/client';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';

interface ImportManifest {
  records: Array<{ botId: string; reportId: string; slug: string; canonicalKey: string; contentHash: string }>;
}

interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: CheckResult[] = [];
function check(name: string, ok: boolean, detail: string): void {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
}

async function fetchJson(url: string): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) as unknown };
  } catch {
    return { status: response.status, body: text.slice(0, 200) };
  }
}

async function main(): Promise<void> {
  const [manifestPathArg, baseUrlArg] = process.argv.slice(2);
  if (!manifestPathArg) throw new Error('Usage: pnpm exec tsx scripts/collection/verify-import.ts <manifest.json> [baseUrl]');
  const baseUrl = baseUrlArg ?? 'http://127.0.0.1:3000';
  const manifest = JSON.parse(readFileSync(resolve(manifestPathArg), 'utf8')) as ImportManifest;
  const manifestIds = manifest.records.map((record) => record.botId);

  config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const validated = validateLocalDatabaseUrl(connectionString);
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: validated }) });

  const todayUtc = utcDateKey();

  try {
    // §十.1 manifest reconciliation
    const importedBots = await client.bot.findMany({
      where: { id: { in: manifestIds } },
      select: { id: true, slug: true, canonicalKey: true, status: true, currentVersionId: true, versions: { select: { contentHash: true } }, reports: { select: { id: true, botVersionId: true } } },
    });
    const byId = new Map(importedBots.map((bot) => [bot.id, bot]));
    const missing = manifestIds.filter((id) => !byId.has(id));
    const slugMismatch = manifest.records.filter((record) => byId.get(record.botId)?.slug !== record.slug).length;
    check('manifest-reconcile', missing.length === 0 && slugMismatch === 0,
      `manifest ${manifestIds.length} bots; missing ${missing.length}; slug mismatches ${slugMismatch}`);

    const totalBots = await client.bot.count();
    const demoBots = await client.bot.count({ where: { slug: { startsWith: 'demo-' } } });
    const activeBots = await client.bot.count({ where: { status: 'active' } });
    const versions = await client.botVersion.count();
    const reports = await client.verificationReport.count();
    const citations = await client.citationSignal.count();
    check('db-counts', totalBots === 8168 && demoBots === 120 && activeBots === 8168,
      `bots ${totalBots} (demo ${demoBots}, active ${activeBots}), versions ${versions}, reports ${reports}, citations ${citations}`);

    // §十.2 each active bot has exactly one current published report
    const badReports = await client.bot.findMany({
      where: { status: 'active' },
      select: { id: true, reports: { where: { status: 'published', isCurrent: true }, select: { id: true } } },
    }).then((rows) => rows.filter((row) => row.reports.length !== 1));
    check('one-current-report-per-active-bot', badReports.length === 0, `violations: ${badReports.length}`);

    // §十.3 rawStorageKey all null
    const rawKeys = await client.botVersion.count({ where: { rawStorageKey: { not: null } } });
    check('raw-storage-key-null', rawKeys === 0, `non-null rawStorageKey rows: ${rawKeys}`);

    // report level distribution in DB
    const levelRows = await client.verificationReport.groupBy({ by: ['safetyLevel', 'status'], _count: { _all: true } });
    const levelSummary = levelRows.map((row) => `${row.safetyLevel}/${row.status}:${row._count._all}`).join(', ');
    console.log(`report levels: ${levelSummary}`);

    // red/yellow must have rule hits
    const redYellow = await client.verificationReport.findMany({
      where: { safetyLevel: { in: ['red', 'yellow'] }, status: 'published' },
      select: { id: true, safetyLevel: true, ruleHits: true },
    });
    const emptyHits = redYellow.filter((row) => !Array.isArray(row.ruleHits) || row.ruleHits.length === 0);
    check('red-yellow-have-ruleHits', emptyHits.length === 0, `red/yellow ${redYellow.length}; without ruleHits ${emptyHits.length}`);

    // §十.5/§十.6 snapshot checks
    const revisions = await client.snapshotRevision.findMany({ where: { snapshotDate: new Date(todayUtc) }, orderBy: { revision: 'asc' } });
    const latestRevision = revisions[revisions.length - 1]?.revision ?? -1;
    const rev0Rows = await client.rankingsSnapshot.count({ where: { snapshotDate: new Date(todayUtc), revision: 0 } });
    check('rev0-preserved', rev0Rows === 120, `revision 0 rows: ${rev0Rows} (demo, untouched)`);
    const revRows = await client.rankingsSnapshot.findMany({ where: { snapshotDate: new Date(todayUtc), revision: latestRevision }, select: { boardType: true, safetyLevel: true, rank: true, score: true, displayScore: true } });
    const byBoard = new Map<string, number>();
    const redRanked = revRows.filter((row) => row.safetyLevel === 'red' && row.rank !== null).length;
    const boardSummary = [...revRows].reduce((acc, row) => acc.set(row.boardType, (acc.get(row.boardType) ?? 0) + 1), new Map<string, number>());
    for (const [board, count] of boardSummary) byBoard.set(board, count);
    check('snapshot-revision-1', latestRevision === 1 && revRows.length === 8251 && redRanked === 0,
      `latest revision ${latestRevision}; rows ${revRows.length}; boards ${JSON.stringify(Object.fromEntries(byBoard))}; red-with-rank ${redRanked}`);

    // gray ×0.8 multiplier spot check: displayScore = min(100, round(100*score/0.8))
    const graySample = revRows.find((row) => row.safetyLevel === 'gray' && row.score > 0);
    const grayOk = graySample ? Math.abs(graySample.displayScore - Math.min(100, Math.round((100 * graySample.score) / 0.8))) <= 1 : true;
    check('gray-display-formula', grayOk, graySample ? `sample score ${graySample.score} display ${graySample.displayScore}` : 'no positive-score gray row');

    // ---------- HTTP checks ----------
    check('dev-server-up', (await fetchJson(`${baseUrl}/api/v1/filters`)).status === 200, `${baseUrl}/api/v1/filters reachable`);

    const lb = await fetchJson(`${baseUrl}/api/v1/leaderboard?page=1&pageSize=50`);
    const lbBody = lb.body as { total?: number; items?: Array<{ botId: string; rank: number | null; safetyLevel: string }>; collapsedRedTotal?: number } | string;
    if (typeof lbBody === 'string') {
      check('leaderboard-api', false, `non-JSON response: ${lbBody}`);
    } else {
      const total = lbBody.total ?? -1;
      const items = lbBody.items ?? [];
      const leaked = JSON.stringify(lbBody).includes('raw_storage_key') || JSON.stringify(lbBody).includes('rawStorageKey');
      // total counts ranked bots only: red bots are folded (8168 - 48 = 8120)
      const noRedRanked = items.every((item) => item.rank !== null && item.safetyLevel !== 'red');
      check('leaderboard-api', lb.status === 200 && total === 8120 && lbBody.collapsedRedTotal === 48 && items.length === 50 && noRedRanked && !leaked,
        `status ${lb.status}; total ${total} (8168 - 48 red folded); items ${items.length}; collapsedRedTotal ${lbBody.collapsedRedTotal}; red leaked into ranks: ${!noRedRanked}; raw_storage_key leaked: ${leaked}`);
      check('leaderboard-pagination', (await fetchJson(`${baseUrl}/api/v1/leaderboard?page=2&pageSize=50`)).status === 200, 'page 2 OK');

      const devPage = await fetchJson(`${baseUrl}/api/v1/leaderboard?page=1&pageSize=20&category=dev`);
      const devBody = devPage.body as { total?: number } | string;
      check('leaderboard-category-dev', devPage.status === 200 && typeof devBody === 'object' && (devBody.total ?? 0) > 0,
        `dev category total ${typeof devBody === 'object' ? devBody.total : '?'}`);

      const lowRisk = await fetchJson(`${baseUrl}/api/v1/leaderboard?page=1&pageSize=20&onlyLowRisk=true`);
      const lowBody = lowRisk.body as { items?: Array<{ safetyLevel: string }>; collapsedRedTotal?: number } | string;
      const lowLeakRed = typeof lowBody === 'object' && (lowBody.items ?? []).some((item) => item.safetyLevel === 'red');
      // with onlyLowRisk=true the API hides the collapsed-red section entirely (collapsedRedTotal: 0 by design)
      check('leaderboard-onlyLowRisk-hides-red', lowRisk.status === 200 && !lowLeakRed && typeof lowBody === 'object' && (lowBody.collapsedRedTotal ?? -1) === 0,
        `red items visible: ${lowLeakRed}; collapsedRedTotal ${typeof lowBody === 'object' ? lowBody.collapsedRedTotal : '?'} (0 by design under onlyLowRisk)`);
    }

    // detail API for red / yellow / gray samples
    const samples = await client.verificationReport.findMany({
      where: { status: 'published', isCurrent: true, bot: { slug: { not: { startsWith: 'demo-' } } } },
      select: { safetyLevel: true, bot: { select: { slug: true } } },
    });
    const pick = (level: string) => samples.find((row) => row.safetyLevel === level)?.bot.slug;
    for (const level of ['red', 'yellow', 'gray']) {
      const slug = pick(level);
      if (!slug) { check(`detail-api-${level}`, false, 'no sample found'); continue; }
      const detail = await fetchJson(`${baseUrl}/api/v1/bots/${slug}`);
      const detailText = JSON.stringify(detail.body);
      check(`detail-api-${level}`, detail.status === 200 && !detailText.includes('raw_storage_key') && !detailText.includes('rawStorageKey'),
        `${slug}: status ${detail.status}; raw_storage_key leaked: ${detailText.includes('raw_storage_key') || detailText.includes('rawStorageKey')}`);
    }

    // pages render (HTML) — includes a real imported bot detail page in zh
    const graySlug = pick('gray');
    const pagePaths = ['/', '/zh/', '/en/', ...(graySlug ? [`/zh/bots/${graySlug}`, `/en/bots/${graySlug}`] : [])];
    for (const path of pagePaths) {
      const response = await fetch(`${baseUrl}${path}`);
      const text = await response.text();
      check(`page-${path}`, response.status === 200 && text.length > 5000, `status ${response.status}; bytes ${text.length}`);
    }

    const failed = results.filter((result) => !result.ok);
    console.log(`\n=== ${results.length - failed.length}/${results.length} checks passed ===`);
    if (failed.length > 0) process.exitCode = 1;
  } finally {
    await client.$disconnect();
  }
}

function utcDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
