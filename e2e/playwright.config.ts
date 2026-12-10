import { defineConfig, devices } from '@playwright/test';

// Runs against the dev stack (`pnpm infra:up && pnpm db:migrate && pnpm dev`), reusing it if it's up.
// Locally it drives the installed Google Chrome (no browser download); CI sets PW_CHANNEL=chromium.
const channel = process.env.PW_CHANNEL ?? 'chrome';

export default defineConfig({
  testDir: 'tests',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    ...devices['Pixel 7'],
    channel: channel === 'chromium' ? undefined : channel,
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'pnpm --dir .. dev',
    url: 'http://localhost:4000/readyz',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
