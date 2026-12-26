import { defineConfig, devices } from "@playwright/test";
const baseURL = "https://127.0.0.1:35443";
export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: ".local/mobile-tls",
  workers: 1,
  timeout: 90000,
  projects: [{ name: "iphone" }],
  testMatch: /[\\/](account|offline|pilot)\.spec\.ts$/,
  grep: /register, configure|S01–S02|S03 · compare the actual draft|R08 · @live Free/,
  use: {
    ...devices["iPhone 13"],
    baseURL,
    ignoreHTTPSErrors: true,
    trace: "off",
    screenshot: "off",
    video: "off",
    reducedMotion: "reduce",
  },
  webServer: {
    command: "node tests/https/web.mjs",
    url: baseURL,
    ignoreHTTPSErrors: true,
    timeout: 60000,
    reuseExistingServer: false,
  },
});
