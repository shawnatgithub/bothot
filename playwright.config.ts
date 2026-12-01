import { defineConfig } from '@playwright/test';
import {
  buildPlaywrightWebServerEnv,
  e2eOrigin,
  E2E_PORT,
  type PlaywrightMode,
} from './tests/e2e/playwright-env';

const mode: PlaywrightMode =
  process.env.E2E_MODE === 'production' ? 'production' : 'development';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: e2eOrigin(),
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
      },
    },
  ],
  webServer: {
    command:
      mode === 'production'
        ? `pnpm build && pnpm start --port ${E2E_PORT}`
        : 'pnpm dev',
    port: E2E_PORT,
    reuseExistingServer: mode !== 'production',
    timeout: mode === 'production' ? 300_000 : 120_000,
    stdout: 'ignore',
    stderr: 'pipe',
    env: buildPlaywrightWebServerEnv(process.env, mode),
  },
});
