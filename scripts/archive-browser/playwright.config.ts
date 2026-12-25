import { defineConfig } from '@playwright/test'

// Separate from the reusable dev server, auth state and seeded suite.
export default defineConfig({
  testDir: '.',
  testMatch: 'lifecycle.spec.ts',
  workers: 1,
  retries: 0,
  timeout: 150_000,
  expect: { timeout: 25_000 },
  use: {
    baseURL: 'http://127.0.0.1:38471',
    actionTimeout: 25_000,
    serviceWorkers: 'block',
  },
  webServer: {
    cwd: process.cwd(),
    command: 'pnpm exec next dev --hostname 127.0.0.1 --port 38471',
    url: 'http://127.0.0.1:38471/login',
    timeout: 120_000,
    reuseExistingServer: false,
  },
})
