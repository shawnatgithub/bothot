import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src'),
      'next/server': path.resolve(import.meta.dirname, 'node_modules/next/server.js'),
      'server-only': fileURLToPath(new URL('./empty.js', import.meta.resolve('server-only'))),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'src/**/*.test.ts'],
    server: {
      deps: {
        inline: ['next-auth'],
      },
    },
    coverage: {
      provider: 'v8',
      include: [
        'src/lib/ranking/**',
        'src/lib/normalize.ts',
        'src/lib/tracking/**',
        'src/lib/audit/**',
        'src/lib/adapters/**',
        'src/lib/auth/**',
        'src/lib/auth.ts',
        'src/lib/news/**',
        'src/lib/public-api/**',
        'src/lib/rbac.ts',
        'src/app/api/auth/**/route.ts',
        'src/app/api/cron/github-citations/route.ts',
        'src/app/api/cron/daily-snapshot/route.ts',
        'src/app/api/cron/news/route.ts',
        'src/app/api/v1/**/route.ts',
        'src/app/api/admin/**/route.ts',
        'src/app/api/cron/cleanup-raw/route.ts',
        'src/app/api/cron/cleanup-events/route.ts',
      ],
      thresholds: {
        lines: 90,
        functions: 90,
        statements: 90,
        branches: 90,
      },
    },
  },
});
