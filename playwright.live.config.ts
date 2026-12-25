import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// All live accounts share one loopback address. Split the real API batches
// with layout suites, especially the multi-client coach and offline recovery.
const plans = /[\\/](account|library|programs|engine|planner|home)\.spec\.ts$/;
const reference =
  /[\\/](account-layout|account-navigation|analytics-layout|home-layout|concepts|carbon)\.spec\.ts$/;
const cycle = /[\\/](analytics|body|social|transfer|billing)\.spec\.ts$/;
const coaching = /[\\/](training-advanced|coach)\.spec\.ts$/;
const layouts =
  /[\\/](coach|social|transfer|planner|programs)-layout\.spec\.ts$/;
const journal = /[\\/](offline|training)\.spec\.ts$/;
export default defineConfig(base, {
  workers: 3,
  projects: [
    { name: "plans", testMatch: plans, grepInvert: /@baseline/ },
    { name: "reference", testMatch: reference, dependencies: ["plans"] },
    { name: "cycle", testMatch: cycle, dependencies: ["reference"] },
    {
      name: "screens",
      testIgnore: [plans, journal, cycle, reference, coaching, layouts],
      dependencies: ["cycle"],
    },
    {
      name: "baseline",
      testMatch: plans,
      grep: /@baseline/,
      dependencies: ["screens"],
    },
    { name: "coaching", testMatch: coaching, dependencies: ["baseline"] },
    { name: "layouts", testMatch: layouts, dependencies: ["coaching"] },
    { name: "journal", testMatch: journal, dependencies: ["layouts"] },
  ],
});
