/** Ops utility: list snapshot revisions with row counts. Usage: pnpm exec tsx scripts/collection/list-snapshots.ts */
import { PrismaPg } from '@prisma/adapter-pg';
import { config } from 'dotenv';
import { PrismaClient } from '../../src/generated/prisma/client';
import { validateLocalDatabaseUrl } from '../seed-demo-bots';

async function main(): Promise<void> {
  config();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');
  const client = new PrismaClient({ adapter: new PrismaPg({ connectionString: validateLocalDatabaseUrl(connectionString) }) });
  try {
    const revisions = await client.snapshotRevision.findMany({ orderBy: [{ snapshotDate: 'desc' }, { revision: 'asc' }] });
    for (const revision of revisions) {
      const rows = await client.rankingsSnapshot.count({ where: { snapshotDate: revision.snapshotDate, revision: revision.revision } });
      console.log(revision.snapshotDate.toISOString().slice(0, 10), `rev${revision.revision}`, revision.triggerType, `${rows} rows`);
    }
    console.log('bots', await client.bot.count(), 'active', await client.bot.count({ where: { status: 'active' } }));
  } finally {
    await client.$disconnect();
  }
}

main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
