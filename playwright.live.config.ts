import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// All live browser sessions use the same loopback IP. Keep the two batches of
// stateful tests apart without changing server limits or retrying failed writes.
const plans = /[\\/](account|library|programs|engine)\.spec\.ts$/;
const cycle = /[\\/]analytics\.spec\.ts$/;
const journal = /[\\/](offline|training|training-advanced)\.spec\.ts$/;
export default defineConfig(base, {
  workers: 3,
  projects: [
    { name: "plans", testMatch: plans },
    {
      name: "screens",
      testIgnore: [plans, journal, cycle],
      dependencies: ["plans"],
    },
    { name: "cycle", testMatch: cycle, dependencies: ["screens"] },
    { name: "journal", testMatch: journal, dependencies: ["cycle"] },
  ],
});
