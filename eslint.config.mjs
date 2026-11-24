import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  {
    ignores: [
      '.next/**',
      'out/**',
      'node_modules/**',
      'src/generated/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      'next-env.d.ts',
      'prisma/migrations/**',
      '.agent-logs/**',
    ],
  },
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Enforced by compliance scanning (scripts/check-compliance.ts);
      // keep ESLint from double-flagging string literals in i18n files.
      'no-restricted-syntax': 'off',
    },
  },
];

export default config;
