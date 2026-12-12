import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "allow" });

async function openControlled(page: Page) {
  await page.goto("/demo?freeze=1");
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await navigator.serviceWorker.getRegistration())?.active?.state,
      ),
    )
    .toBe("activated");
  // No forced takeover on first install. A new navigation gets the worker.
  await page.reload();
  await page.waitForFunction(
    () => navigator.serviceWorker.controller?.state === "activated",
  );
  // The controller exists before hydration. Let the app's own registration run
  // before requesting a different script URL or taking the browser offline.
  await expect(page.locator('[data-concept][data-ready="true"]')).toBeVisible();
}

test("PWA scopes the manifest and caches only public, pinned files", async ({
  page,
  request,
}) => {
  await openControlled(page);
  const origin = new URL(page.url()).origin;
  const manifestLink = page.locator('link[rel="manifest"]');
  await expect(manifestLink).toHaveAttribute("href", /\/manifest\.webmanifest/);
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({
    name: "Enix Fit",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    icons: [
      { sizes: "192x192", purpose: "any" },
      { sizes: "512x512", purpose: "any" },
      { sizes: "512x512", purpose: "maskable" },
    ],
  });
  const registration = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return {
      scope: reg.scope,
      script: reg.active?.scriptURL,
      update: reg.updateViaCache,
    };
  });
  expect(registration).toEqual({
    scope: origin + "/",
    script: origin + "/sw.js",
    update: "none",
  });
  const statuses = await page.evaluate(() =>
    Promise.all(
      [
        "/api/v1/auth/csrf",
        "/api/v1/profile",
        "/api/health/live",
        "/",
        "/status",
        "/demo",
      ].map(async (path) => (await fetch(path)).status),
    ),
  );
  if (process.env.ENIX_LIVE === "1")
    expect(statuses.slice(0, 3)).toEqual([200, 401, 200]);
  const urls = await page.evaluate(async () => {
    const all = await Promise.all(
      (await caches.keys()).map(async (key) =>
        (await (await caches.open(key)).keys()).map((entry) => entry.url),
      ),
    );
    return all.flat().sort();
  });
  const apple = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute("href");
  const files = [
    "/offline.html",
    apple,
    ...manifest.icons.map((icon: { src: string }) => icon.src),
  ];
  expect(urls).toEqual(files.map((file) => origin + file).sort());
});

test("real network loss shows a bilingual public fallback and retry reopens the app", async ({
  page,
  context,
}) => {
  await openControlled(page);
  await context.setOffline(true);
  // Probe from the actual application, before the fallback's CSP blocks all fetches.
  const unexpected = await page.evaluate(async () => {
    const paths = [
      "/api/v1/auth/csrf",
      "/api/v1/profile",
      "/api/health/live",
      "/profile",
      "/auth",
      "/",
    ];
    const responses = await Promise.allSettled(
      paths.map((path) => fetch(path, { cache: "no-store" })),
    );
    return paths.filter((_, i) => responses[i]?.status === "fulfilled");
  });
  expect(unexpected).toEqual([]);
  const response = await page.goto("/?pwa=offline");
  expect(response?.fromServiceWorker()).toBe(true);
  await expect(page.getByRole("heading")).toHaveText("Нет связи / Offline");
  await expect(page.locator("main img")).toHaveJSProperty("naturalWidth", 192);
  const retry = page.getByRole("link", { name: "Повторить / Try again" });
  await expect(retry).toHaveAttribute("href", "/");
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme });
    for (const [width, height] of [
      [360, 800],
      [390, 844],
      [430, 932],
      [768, 1024],
      [1280, 800],
      [1440, 900],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(retry).toBeInViewport();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      if (process.env.ENIX_SHOTS === "1" && (width === 390 || width === 1440)) {
        await page.screenshot({
          path: `test-results/pwa/offline-${width}-${colorScheme}.png`,
        });
      }
    }
  }
  await context.setOffline(false);
  await retry.click();
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
});

test("an updated worker waits while the current tab remains active", async ({
  page,
}) => {
  await openControlled(page);
  // Changing the script URL asks the browser to install a successor in this test context.
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js?update-check=1", {
      scope: "/",
      updateViaCache: "none",
    });
  });
  const script = new URL("/sw.js", page.url()).href;
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration();
        return {
          controller: navigator.serviceWorker.controller?.scriptURL,
          active: reg?.active?.scriptURL,
          waiting: reg?.waiting?.scriptURL,
          state: reg?.waiting?.state,
        };
      }),
    )
    .toEqual({
      controller: script,
      active: script,
      waiting: script + "?update-check=1",
      state: "installed",
    });
});
