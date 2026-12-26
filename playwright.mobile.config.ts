import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

export default defineConfig(base, {
  outputDir: ".local/mobile-results",
  workers: 1,
  projects: [
    {
      name: "pixel",
      testMatch: /[\\/](offline|pilot)\.spec\.ts$/,
      use: { ...devices["Pixel 5"] },
    },
    {
      name: "iphone",
      testMatch: "offline-layout.spec.ts",
      grep: /S01/,
      use: { ...devices["iPhone 13"] },
    },
  ],
});
