import { defineConfig } from "@playwright/test";

const baseURL = process.env.ENIX_WEB_URL ?? "http://127.0.0.1:3000";
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL, trace: "retain-on-failure", reducedMotion: "reduce" },
  webServer: process.env.ENIX_WEB_URL
    ? undefined
    : {
        command: "npm run start",
        url: baseURL,
        timeout: 60000,
        reuseExistingServer: !process.env.CI,
      },
});
