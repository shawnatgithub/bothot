/**
 * T-14 新闻聚合：手动抓取脚本（本地替代 Vercel Cron）。
 * 用法：pnpm exec tsx scripts/news/fetch-news.ts [--force] [--slug=<slug>]
 * 输出 JSON 摘要；仅写 loopback `bothot*` 数据库，永不打印连接串。
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config as dotenvConfig } from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';
import { runNewsRefresh } from '../../src/lib/news/ingest';

dotenvConfig();

function parseArgs(argv: readonly string[]): { force: boolean; slug?: string } {
  let force = false;
  let slug: string | undefined;
  for (const arg of argv.slice(2)) {
    if (arg === '--force') force = true;
    else if (arg.startsWith('--slug=')) slug = arg.slice('--slug='.length);
  }
  return { force, slug };
}

async function createClient(): Promise<PrismaClient> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: validateLocalDatabaseUrl(connectionString) }),
  });
}

async function main(): Promise<void> {
  const { force, slug } = parseArgs(process.argv);
  const client = await createClient();
  try {
    const result = await runNewsRefresh(client, {
      trigger: 'manual',
      force,
      sourceSlug: slug,
    });
    console.log(JSON.stringify({ ok: result.ok, ...result }, null, 2));
    if (!result.ok) process.exitCode = 3;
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
