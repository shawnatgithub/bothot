/**
 * T-14 审核建议修复：清洗存量新闻摘要（Google News RSS 的
 * <description> 去除 HTML 后常与标题完全相同或仅是标题前缀）。
 * 幂等：重复摘要置为 null（前端即不渲染摘要区）。可重复执行。
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config as dotenvConfig } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';
import { isDuplicateSummary } from '../../src/lib/news/normalize';

dotenvConfig();

async function createClient(): Promise<PrismaClient> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: validateLocalDatabaseUrl(connectionString) }),
  });
}

/** 与 ingest 同一套判定（isDuplicateSummary），逐行比对后置空重复摘要。 */
export async function cleanupDuplicateSummaries(client: PrismaClient): Promise<number> {
  const rows = await client.newsArticle.findMany({
    where: { summary: { not: null } },
    select: { id: true, title: true, summary: true },
  });
  let cleaned = 0;
  for (const row of rows) {
    if (row.summary && isDuplicateSummary(row.title, row.summary)) {
      await client.newsArticle.update({ where: { id: row.id }, data: { summary: null } });
      cleaned += 1;
    }
  }
  return cleaned;
}

async function main(): Promise<void> {
  const client = await createClient();
  try {
    const cleaned = await cleanupDuplicateSummaries(client);
    const remaining = await client.newsArticle.count({ where: { summary: { not: null } } });
    console.log(JSON.stringify({ ok: true, cleaned, articlesWithSummary: remaining }));
  } finally {
    await client.$disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }));
    process.exitCode = 1;
  });
}
