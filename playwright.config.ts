import { defineConfig, devices } from '@playwright/test';

// BASE_URL=https://… npx playwright test   → test a deployed copy instead of a local build.
const remote = process.env.BASE_URL;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: remote ?? 'http://localhost:4173/' },
  projects: [
    // WebKit = Safari's engine, emulating the real target device.
    { name: 'iphone-16-pro', use: { ...devices['iPhone 16 Pro'] } },
    // iPad 9th gen (10.2", MK2K3LL/A) has the same 810x1080 screen as the gen 7 profile.
    { name: 'ipad-9-portrait', use: { ...devices['iPad (gen 7)'] } },
    { name: 'ipad-9-landscape', use: { ...devices['iPad (gen 7) landscape'] } },
    { name: 'desktop-chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: remote ? undefined : {
    command: 'npm run build && npx http-server dist -c-1 -p 4173 -s',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
  },
});
