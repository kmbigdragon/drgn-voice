import { defineConfig } from '@playwright/test'
import { baseURL } from './server.ts'

export default defineConfig({
  testDir: 'tests',
  globalSetup: './global-setup.ts',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL,
    locale: 'en-US',
    viewport: { width: 1360, height: 820 },
    permissions: ['microphone', 'camera'],
    // Playwright's own Chromium has no H.264, so an installed browser is used.
    channel: process.env.E2E_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome'),
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        // Camera, microphone and screen: nothing real is captured.
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
