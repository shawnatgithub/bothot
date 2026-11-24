/**
 * Seed: connector risk dictionary, categories, and the initial ranking
 * parameter version (PRD §6.2/§6.5/§6.8). Idempotent — safe to re-run.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });

const CONNECTORS: { key: string; name: string; riskRule: string | null; icon: string }[] = [
  { key: 'gmail', name: 'Gmail', riskRule: 'Y-01', icon: 'gmail' },
  { key: 'email_read', name: 'Email (read)', riskRule: 'Y-06', icon: 'email' },
  { key: 'notion', name: 'Notion', riskRule: null, icon: 'notion' },
  { key: 'github', name: 'GitHub', riskRule: 'Y-02', icon: 'github' },
  { key: 'figma', name: 'Figma', riskRule: null, icon: 'figma' },
  { key: 'google_sheets', name: 'Google Sheets', riskRule: null, icon: 'sheets' },
  { key: 'google_drive', name: 'Google Drive', riskRule: 'Y-06', icon: 'drive' },
  { key: 'google_calendar', name: 'Google Calendar', riskRule: null, icon: 'calendar' },
  { key: 'slack', name: 'Slack', riskRule: 'Y-01', icon: 'slack' },
  { key: 'discord', name: 'Discord', riskRule: 'Y-01', icon: 'discord' },
  { key: 'x_post', name: 'X (post)', riskRule: 'Y-01', icon: 'x' },
  { key: 'webhook', name: 'Webhook', riskRule: 'Y-01', icon: 'webhook' },
  { key: 'http_request', name: 'HTTP Request', riskRule: null, icon: 'http' },
  { key: 'stripe', name: 'Stripe', riskRule: 'Y-04', icon: 'stripe' },
  { key: 'coinbase', name: 'Coinbase', riskRule: 'Y-04', icon: 'coinbase' },
  { key: 'robinhood', name: 'Robinhood', riskRule: 'Y-04', icon: 'robinhood' },
  { key: 'plaid', name: 'Plaid', riskRule: 'Y-04', icon: 'plaid' },
  { key: 'cloud_exec', name: 'Cloud Computer (exec)', riskRule: 'Y-03', icon: 'terminal' },
  { key: 'file_write', name: 'Cloud Files (write)', riskRule: 'Y-03', icon: 'files' },
  { key: 'search_web', name: 'Web Search', riskRule: null, icon: 'search' },
];

const CATEGORIES: { key: string; nameEn: string; nameZh: string }[] = [
  { key: 'dev', nameEn: 'Development', nameZh: '研发' },
  { key: 'creator', nameEn: 'Content Creation', nameZh: '自媒体' },
  { key: 'research', nameEn: 'Research', nameZh: '调研' },
  { key: 'office', nameEn: 'Office Assistant', nameZh: '办公幕僚' },
];

// PRD §6.2 (D12/D13/D11/D25), §6.4 (D26), §6.5 (D27). Parameters are
// versioned; changes require product-owner approval and are written to
// the audit log (§6.8).
const RANKING_PARAMS_V1 = {
  weights: {
    w_github: 0.45,
    w_x: 0.35,
    w_blog_reddit: 0.2,
  },
  channel_cap: 1.0,
  safety_multipliers: { green: 1.0, yellow: 1.0, gray: 0.8 },
  display_denominator_phase1: 0.8,
  small_sample_min_bots: 20,
  new_board_window_days: 30,
  rank_delta_days: 7,
  rank_delta_hidden_days: 7,
  trending: {
    decay_g: 1.8,
    min_unique_citers_7d: 3,
    open_after_days: 14,
    open_min_bots_7d: 10,
    simple_min_unique_citers: 1,
  },
  same_score_tiebreak: 'recent_citation_then_collected_at',
};

async function main() {
  for (const c of CONNECTORS) {
    await prisma.connector.upsert({
      where: { key: c.key },
      update: { name: c.name, riskRule: c.riskRule, icon: c.icon },
      create: { key: c.key, name: c.name, riskRule: c.riskRule, icon: c.icon },
    });
  }
  console.log(`Connectors: ${CONNECTORS.length}`);

  for (const cat of CATEGORIES) {
    await prisma.category.upsert({
      where: { key: cat.key },
      update: { nameEn: cat.nameEn, nameZh: cat.nameZh },
      create: cat,
    });
  }
  console.log(`Categories: ${CATEGORIES.length}`);

  const existingParams = await prisma.rankingParam.findUnique({
    where: { version: 'v1' },
  });
  if (!existingParams) {
    await prisma.rankingParam.create({
      data: {
        version: 'v1',
        params: RANKING_PARAMS_V1,
        effectiveFrom: new Date('2026-01-01T00:00:00Z'),
        createdBy: 'seed',
      },
    });
    console.log('Ranking params: v1 created');
  } else {
    console.log('Ranking params: v1 already exists, skipped');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
