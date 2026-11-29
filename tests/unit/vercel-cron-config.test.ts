import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const vercelConfig = JSON.parse(
  readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'),
) as { crons: Array<{ path: string; schedule: string }> };

describe('production cron schedules', () => {
  it('schedules every required job in UTC without invoking it', () => {
    expect(vercelConfig.crons).toEqual([
      { path: '/api/cron/daily-snapshot', schedule: '0 0 * * *' },
      { path: '/api/cron/github-citations', schedule: '0 1 * * *' },
      { path: '/api/cron/cleanup-raw', schedule: '0 2 * * *' },
      { path: '/api/cron/cleanup-events', schedule: '0 3 * * *' },
      { path: '/api/cron/news', schedule: '0 */6 * * *' },
    ]);
  });
});
