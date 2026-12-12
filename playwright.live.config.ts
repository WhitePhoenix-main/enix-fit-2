import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The three live batches share one loopback address. Run UI suites between them
// so the MVP cycle and vault recovery don't consume the same request budget.
const plans = /[\\/](account|library|programs|engine|planner)\.spec\.ts$/;
const reference =
  /[\\/](account-layout|account-navigation|analytics-layout|concepts|carbon)\.spec\.ts$/;
const cycle = /[\\/](analytics|body|social|transfer|billing)\.spec\.ts$/;
const journal = /[\\/](offline|training|training-advanced|coach)\.spec\.ts$/;
export default defineConfig(base, {
  workers: 3,
  projects: [
    { name: "plans", testMatch: plans },
    { name: "reference", testMatch: reference, dependencies: ["plans"] },
    { name: "cycle", testMatch: cycle, dependencies: ["reference"] },
    {
      name: "screens",
      testIgnore: [plans, journal, cycle, reference],
      dependencies: ["cycle"],
    },
    { name: "journal", testMatch: journal, dependencies: ["screens"] },
  ],
});
