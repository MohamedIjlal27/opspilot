import { defineConfig } from '@playwright/test';

// Locally this drives the installed Chrome (no browser download); CI installs Playwright's Chromium instead.
export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1, // the stack keeps state in memory; journeys are written to tolerate earlier runs but not parallelism
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:3000', channel: process.env.CI ? undefined : 'chrome', trace: 'retain-on-failure' },
  webServer: [
    { cwd: '..', command: 'npm run dev -w @opspilot/mock-core', url: 'http://localhost:4100/health', reuseExistingServer: !process.env.CI, timeout: 60_000 },
    { cwd: '..', command: 'npm run dev -w @opspilot/api', url: 'http://localhost:4000/health', reuseExistingServer: !process.env.CI, timeout: 90_000, env: { AUTH_MODE: 'dev', LLM_PROVIDER: 'stub' } },
    { cwd: '..', command: 'npm run dev -w @opspilot/web', url: 'http://localhost:3000', reuseExistingServer: !process.env.CI, timeout: 90_000 },
  ],
});
