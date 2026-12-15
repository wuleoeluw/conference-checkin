import { defineConfig, devices } from '@playwright/test'

const isCi = process.env.CI === 'true'

export default defineConfig({
  testDir: './test/e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  retries: isCi ? 2 : 0,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3310',
    trace: 'on-first-retry'
  },
  projects: [
    {
      name: 'chromium-mobile',
      use: {
        ...devices['Pixel 7']
      }
    }
  ],
  webServer: {
    command:
      'pnpm exec nuxt build && pnpm exec nuxt preview --port 3310 --host 127.0.0.1',
    port: 3310,
    reuseExistingServer: false,
    timeout: 240_000
  }
})
