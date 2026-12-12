import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { resolve } from "node:path";
import { expect, type Page } from "@playwright/test";
import type { Profile } from "@enix/api-client";

// Only the local test runner can invoke the development simulator. No HTTP grant route.
export async function testTier(
  page: Page,
  tier: "free" | "pro" | "trainer",
  reload = true,
) {
  expect(process.env.ENIX_LIVE).toBe("1");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(page.url()).origin,
  );
  await expect(page.locator("nav [data-section=profile]")).toBeVisible();
  const response = await page.request.get("/api/v1/profile");
  expect(response.status()).toBe(200);
  const { id, email } = (await response.json()) as Profile;
  expect(email.endsWith("@example.invalid")).toBe(true);
  expect(id).toMatch(/^[a-f0-9-]{36}$/i);
  const configuration =
    process.env.ENIX_API_CONFIGURATION === "Release" ? "Release" : "Debug";
  const cwd = resolve("backend/EnixFit.Api");
  try {
    await promisify(execFile)(
      "dotnet",
      [
        resolve(cwd, "bin", configuration, "net10.0", "EnixFit.Api.dll"),
        "--simulate-tier",
        id,
        tier,
      ],
      {
        cwd,
        windowsHide: true,
        timeout: 30000,
        env: {
          ...process.env,
          ASPNETCORE_ENVIRONMENT: "Development",
          DOTNET_ENVIRONMENT: "Development",
          OTEL_EXPORTER_OTLP_ENDPOINT: "",
        },
      },
    );
  } catch {
    throw new Error(
      "Local billing simulation failed. Check Development API build, migrations and test database environment.",
    );
  }
  const check = await page.request.get("/api/v1/profile");
  expect(check.status()).toBe(200);
  expect(((await check.json()) as Profile).entitlements?.tier).toBe(tier);
  if (reload) {
    await page.reload();
    await expect(page.locator("nav [data-section=profile]")).toBeVisible();
  }
}
