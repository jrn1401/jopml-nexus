import { defineConfig, devices } from "@playwright/test";

// E2E gegen den echten Produktions-Build (vite preview), ohne Netz zu Supabase: lokaler Modus.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:4173/", trace: "off", acceptDownloads: true },
  webServer: { command: "npx vite preview --port 4173 --strictPort", url: "http://localhost:4173/", reuseExistingServer: !process.env.CI, timeout: 60_000 },
  projects: [
    { name: "desktop", use: { browserName: "chromium", viewport: { width: 1440, height: 900 } } },
    { name: "ipad", use: { ...devices["iPad Pro 11 landscape"], browserName: "chromium" }, testMatch: /(touch|responsive)\.spec\.ts/ },
    { name: "ipad-portrait", use: { ...devices["iPad Pro 11"], browserName: "chromium" }, testMatch: /responsive\.spec\.ts/ },
    { name: "phone", use: { ...devices["iPhone 13"], browserName: "chromium" }, testMatch: /responsive\.spec\.ts/ },
  ],
});
