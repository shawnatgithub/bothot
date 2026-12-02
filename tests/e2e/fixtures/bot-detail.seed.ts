import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Prisma, PrismaClient } from '../../../src/generated/prisma/client';
import {
  clearPostgresEnvironment,
  resolveE2EDatabaseUrl,
  validateConnectionString,
} from '../database-url';

export { validateConnectionString } from '../database-url';

const DAY_MS = 86_400_000;
export const T10_E2E_LONG_TOKEN = 'x'.repeat(400);
const LONG_TOKEN = T10_E2E_LONG_TOKEN;
const CONNECTOR_KEY = 't10-e2e-github';
const CATEGORY_KEY = 't10-e2e-development';
const SLUGS = [
  't10-e2e-fallback',
  't10-e2e-mt',
  't10-e2e-archived',
  't10-e2e-archived-old',
  't10-e2e-green',
] as const;

async function createClient(connectionString: string): Promise<PrismaClient> {
  validateConnectionString(connectionString);
  // 生成的 Prisma 客户端使用 import.meta，Playwright worker 的 CJS 转译无法加载，
  // 因此只在 tsx 子进程里通过原生 ESM 动态导入。
  const clientModule = await import(pathToFileURL(path.resolve(
    process.cwd(),
    'src/generated/prisma/client.ts',
  )).href) as typeof import('../../../src/generated/prisma/client');
  return new clientModule.PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
}

async function removeFixtures(tx: Prisma.TransactionClient): Promise<void> {
  const bots = await tx.bot.findMany({
    where: { slug: { in: [...SLUGS] } },
    select: { id: true },
  });
  const botIds = bots.map((bot) => bot.id);

  if (botIds.length > 0) {
    const versions = await tx.botVersion.findMany({
      where: { botId: { in: botIds } },
      select: { id: true },
    });
    const versionIds = versions.map((version) => version.id);
    const reportScope: Prisma.VerificationReportWhereInput = {
      OR: [
        { botId: { in: botIds } },
        ...(versionIds.length > 0 ? [{ botVersionId: { in: versionIds } }] : []),
      ],
    };
    const appealScope: Prisma.AppealWhereInput = {
      OR: [
        { botId: { in: botIds } },
        ...(versionIds.length > 0 ? [{ botVersionId: { in: versionIds } }] : []),
      ],
    };

    await tx.appeal.deleteMany({ where: appealScope });
    await tx.submission.deleteMany({ where: { botId: { in: botIds } } });
    await tx.verificationReport.deleteMany({ where: reportScope });
    await tx.citationSignal.deleteMany({ where: { botId: { in: botIds } } });
    await tx.rankingsSnapshot.deleteMany({ where: { botId: { in: botIds } } });
    await tx.inSiteVote.deleteMany({ where: { botId: { in: botIds } } });
    await tx.bookmark.deleteMany({ where: { botId: { in: botIds } } });
    await tx.outboundClickEvent.deleteMany({ where: { botId: { in: botIds } } });
    await tx.inSiteMetricsDaily.deleteMany({ where: { botId: { in: botIds } } });
    await tx.botUrlAlias.deleteMany({ where: { botId: { in: botIds } } });
    await tx.botConnector.deleteMany({ where: { botId: { in: botIds } } });
    await tx.botCategory.deleteMany({ where: { botId: { in: botIds } } });
    await tx.botVersion.deleteMany({ where: { botId: { in: botIds } } });
    await tx.bot.deleteMany({ where: { id: { in: botIds } } });
  }

  await tx.connector.deleteMany({ where: { key: CONNECTOR_KEY } });
  await tx.category.deleteMany({ where: { key: CATEGORY_KEY } });
}

async function seedFixtures(tx: Prisma.TransactionClient): Promise<void> {
  const now = new Date();
  const currentUtcDay = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const archived30 = new Date(currentUtcDay - 30 * DAY_MS);
  const archived31 = new Date(currentUtcDay - 31 * DAY_MS);
  const fixtures = [
    {
      slug: 't10-e2e-fallback',
      name: 'T10 E2E Fallback Bot',
      safetyLevel: 'red',
      zhProofread: false,
      summaryZhProofread: true,
      archivedAt: null,
    },
    {
      slug: 't10-e2e-mt',
      name: 'T10 E2E Machine Translation Bot',
      safetyLevel: 'yellow',
      zhProofread: true,
      summaryZhProofread: false,
      archivedAt: null,
    },
    {
      slug: 't10-e2e-archived',
      name: 'T10 E2E Archived 30 Days Bot',
      safetyLevel: 'yellow',
      zhProofread: true,
      summaryZhProofread: true,
      archivedAt: archived30,
    },
    {
      slug: 't10-e2e-archived-old',
      name: 'T10 E2E Archived 31 Days Bot',
      safetyLevel: 'yellow',
      zhProofread: true,
      summaryZhProofread: true,
      archivedAt: archived31,
    },
    {
      slug: 't10-e2e-green',
      name: 'T10 E2E Green Bot',
      safetyLevel: 'green',
      zhProofread: true,
      summaryZhProofread: true,
      archivedAt: null,
    },
  ] as const;

  await tx.connector.create({
    data: {
      key: CONNECTOR_KEY,
      name: 'GitHub',
      riskRule: 'Y-02',
      icon: 'github',
    },
  });
  await tx.category.create({
    data: {
      key: CATEGORY_KEY,
      nameEn: 'Development',
      nameZh: '研发',
    },
  });

  for (const [index, fixture] of fixtures.entries()) {
    const botId = `t10-e2e-bot-${index}`;
    const versionId = `t10-e2e-version-${index}`;
    const archived = fixture.archivedAt !== null;

    await tx.bot.create({
      data: {
        id: botId,
        slug: fixture.slug,
        name: fixture.name,
        officialUrl: `https://x.ai/bot/${fixture.slug}`,
        canonicalKey: `https://x.ai/bot/${fixture.slug}`,
        source: 'official_marketplace',
        status: archived ? 'archived' : 'active',
        archivedAt: fixture.archivedAt,
        currentVersionId: versionId,
        authorHandle: fixture.slug === 't10-e2e-fallback' ? LONG_TOKEN : 't10-e2e-author',
        hasRoutine: true,
        firstCitedAt: now,
        collectedAt: now,
        summaryEn: fixture.slug === 't10-e2e-fallback'
          ? `Coordinates development work and summarizes public repository activity. ${LONG_TOKEN}`
          : 'Coordinates development work and summarizes public repository activity.',
        summaryZh: fixture.slug === 't10-e2e-fallback'
          ? `协调研发工作并总结公开仓库动态。${LONG_TOKEN}`
          : '协调研发工作并总结公开仓库动态。',
        summaryZhProofread: fixture.summaryZhProofread,
        connectors: {
          create: {
            connector: { connect: { key: CONNECTOR_KEY } },
            scope: 'write',
          },
        },
        categories: {
          create: {
            category: { connect: { key: CATEGORY_KEY } },
          },
        },
      },
    });
    await tx.botVersion.create({
      data: {
        id: versionId,
        botId,
        contentHash: `t10-e2e-hash-${index}`,
        fetchedAt: now,
        rawStorageKey: `raw/${botId}/${versionId}`,
      },
    });
    await tx.verificationReport.create({
      data: {
        id: `t10-e2e-report-${index}`,
        botId,
        botVersionId: versionId,
        safetyLevel: fixture.safetyLevel,
        subTags: fixture.slug === 't10-e2e-fallback'
          ? ['approval_declared', 'has_routine', `unbroken_${LONG_TOKEN}`]
          : ['approval_declared', 'has_routine'],
        ruleHits: [
          {
            rule_id: 'R-01',
            evidence_en: `English R-01 evidence${fixture.slug === 't10-e2e-fallback' ? ` ${LONG_TOKEN}` : ''}`,
            evidence_zh: `中文 R-01 证据${fixture.slug === 't10-e2e-fallback' ? LONG_TOKEN : ''}`,
          },
          {
            rule_id: 'Y-02',
            evidence_en: 'English Y-02 evidence',
            evidence_zh: '中文 Y-02 证据',
          },
          ...(fixture.slug === 't10-e2e-fallback' ? [
            {
              rule_id: 'G-99',
              evidence_en: 'English unknown-rule evidence',
              evidence_zh: '中文未知规则证据',
            },
            {
              rule_id: `R-${LONG_TOKEN}`,
              evidence_en: 'English long-rule evidence',
              evidence_zh: '中文长规则证据',
            },
          ] : []),
        ],
        auditMode: 'manual',
        scannedAt: now,
        zhProofread: fixture.zhProofread,
        status: 'published',
        isCurrent: true,
        publishedAt: now,
      },
    });
    await tx.citationSignal.createMany({
      data: [
        {
          id: `t10-e2e-citation-${index}-github`,
          botId,
          sourceType: 'github',
          sourceUrl: `https://github.com/t10-e2e/${fixture.slug}`,
          citerHandle: fixture.slug === 't10-e2e-fallback' ? LONG_TOKEN : 't10-e2e-repository-author',
          citedAt: now,
          collectedVia: 'manual',
        },
        {
          id: `t10-e2e-citation-${index}-x`,
          botId,
          sourceType: 'x',
          sourceUrl: `https://x.com/t10_e2e/status/${index}`,
          citerHandle: 't10-e2e-post-author',
          citedAt: now,
          collectedVia: 'api',
        },
      ],
    });
  }
}

function runFixtureCommand(command: 'seed' | 'cleanup'): void {
  const result = spawnSync(process.execPath, ['--import', 'tsx', __filename, command], {
    encoding: 'utf8',
    env: process.env,
    stdio: 'pipe',
  });
  if (result.status !== 0) {
    const detail = result.stderr?.trim() || result.error?.message || 'unknown error';
    throw new Error(`T-10 E2E fixture ${command} failed: ${detail}`);
  }
}

async function runAsCli(command: 'seed' | 'cleanup'): Promise<void> {
  const connectionString = resolveE2EDatabaseUrl(process.env.DATABASE_URL);
  if (!connectionString) {
    throw new Error('T-10 E2E fixture requires a valid loopback test DATABASE_URL.');
  }
  clearPostgresEnvironment(process.env);
  const client = await createClient(connectionString);
  try {
    if (command === 'seed') {
      await client.$transaction(async (tx) => {
        await removeFixtures(tx);
        await seedFixtures(tx);
      });
    } else {
      await client.$transaction(removeFixtures);
    }
  } finally {
    await client.$disconnect().catch(() => undefined);
  }
}

export async function seedBotDetailFixtures(): Promise<(() => Promise<void>) | null> {
  if (!resolveE2EDatabaseUrl(process.env.DATABASE_URL)) return null;

  clearPostgresEnvironment(process.env);
  try {
    runFixtureCommand('seed');
  } catch (error) {
    try {
      runFixtureCommand('cleanup');
    } catch {
      // Best-effort cleanup must not hide the original setup failure.
    }
    throw error;
  }

  let cleaned = false;
  return async () => {
    if (cleaned) return;
    cleaned = true;
    runFixtureCommand('cleanup');
  };
}

const cliCommand = process.argv[2];
if (cliCommand === 'seed' || cliCommand === 'cleanup') {
  runAsCli(cliCommand).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
