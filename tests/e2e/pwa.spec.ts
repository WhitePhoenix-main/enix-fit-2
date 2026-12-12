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

async function preparePublicFiles(page: Page) {
  // Exercise the SW contract in a fresh browser without a user, key or journal.
  const ready = await page.evaluate(async () => {
    const worker = (await navigator.serviceWorker.ready).active;
    if (!worker) return false;
    return new Promise<boolean>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = ({ data }) => {
        channel.port1.close();
        resolve(data === true);
      };
      worker.postMessage("enix:prepare-shell", [channel.port2]);
    });
  });
  expect(ready).toBe(true);
}

test("prepared public shell hydrates after closing all windows offline, without caching an account", async ({
  page,
  context,
}) => {
  test.setTimeout(60_000);
  await openControlled(page);
  await page.goto("/");
  await expect(page.locator("[data-account]")).toBeVisible();
  await preparePublicFiles(page);
  await preparePublicFiles(page);
  const paths = await page.evaluate(async () => {
    await Promise.all(
      [
        "/api/v1/profile",
        "/api/v1/training",
        "/api/v1/auth/csrf",
        "/?_rsc=probe",
      ].map((url) => fetch(url, { cache: "no-store" })),
    );
    const names = (await caches.keys()).filter((name) =>
      name.startsWith("enix-fit-shell-"),
    );
    if (names.length !== 1) throw new Error("Expected one prepared shell");
    const cache = await caches.open(names[0]!);
    const html = await (await cache.match("/offline-app.html"))?.text();
    if (
      !html?.includes('data-account="loading"') ||
      /<form\b|\/api\//i.test(html)
    )
      throw new Error("Unexpected content in the static bootstrap");
    return (await cache.keys()).map((item) => item.url);
  });
  const origin = new URL(page.url()).origin;
  for (const path of paths) {
    expect(new URL(path).origin).toBe(origin);
    expect(path.slice(origin.length)).toMatch(
      /^\/(?:offline-app\.html|manifest\.webmanifest|icon\.svg|carbon\.webp|_next\/static\/(?:chunks\/[\w-]{8,}\.(?:js|css)|media\/[\w-]+\.[\w-]{8,}\.woff2))$/,
    );
  }
  await context.setOffline(true);
  await page.close();
  for (const route of ["/", "/#workout"]) {
    const reopened = await context.newPage();
    const failed: string[] = [];
    reopened.on("requestfailed", (request) => {
      if (new URL(request.url()).pathname.startsWith("/_next/static/"))
        failed.push(request.resourceType());
    });
    await reopened.addInitScript(() => {
      const directives: string[] = [];
      Object.assign(window, { directives });
      document.addEventListener("securitypolicyviolation", (event) => {
        directives.push(event.effectiveDirective);
      });
    });
    const response = await reopened.goto(route);
    expect(response?.fromServiceWorker()).toBe(true);
    expect(response?.headers()["content-security-policy"]).toContain(
      "script-src 'self' 'sha256-",
    );
    await expect(reopened.locator("[data-account]")).toHaveAttribute(
      "data-account",
      /^(?!loading$).+/,
    );
    const resources = await reopened.evaluate(async () => {
      for (const src of [
        "/icons/carbon-v1-192.png",
        "/icon.svg",
        "/carbon.webp",
      ]) {
        const image = new Image();
        image.src = src;
        await image.decode();
      }
      const fonts = await Promise.all(
        ["Manrope Variable", "Roboto Condensed Variable"].map((family) =>
          document.fonts.load('600 18px "' + family + '"', "Дневник Log"),
        ),
      );
      const denied = await Promise.allSettled(
        [
          "/api/v1/profile",
          "/api/v1/training",
          "/api/v1/auth/csrf",
          "/?_rsc=probe",
        ].map((url) => fetch(url, { cache: "no-store" })),
      );
      return {
        fonts: fonts.every((group) => group.length > 0),
        manifest: (await fetch("/manifest.webmanifest")).ok,
        networkOnly: denied.every((item) => item.status === "rejected"),
        directives: (window as Window & { directives?: string[] }).directives,
      };
    });
    expect(resources).toEqual({
      fonts: true,
      manifest: true,
      networkOnly: true,
      directives: [],
    });
    expect(failed).toEqual([]);
    await reopened.close();
  }
});

test("an incomplete shell is never advertised as a working offline application", async ({
  page,
  context,
}) => {
  await openControlled(page);
  await page.goto("/");
  await preparePublicFiles(page);
  // Simulate partial cache loss inside this isolated browser context.
  await page.evaluate(async () => {
    const name = (await caches.keys()).find((key) =>
      key.startsWith("enix-fit-shell-"),
    );
    const cache = await caches.open(name!);
    const js = (await cache.keys()).find((key) => key.url.endsWith(".js"));
    if (!js || !(await cache.delete(js)))
      throw new Error("Expected a cached script");
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole("heading")).toHaveText("Нет связи / Offline");
  await context.setOffline(false);
  await page.reload();
  await preparePublicFiles(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    /^(?!loading$).+/,
  );
});

test("Online application and site use the same local resource boundaries", async ({
  page,
}) => {
  const violations: string[] = [];
  await page.exposeFunction("recordBlockedResource", (directive: string) =>
    violations.push(directive),
  );
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) =>
      (
        window as typeof window & {
          recordBlockedResource: (value: string) => void;
        }
      ).recordBlockedResource(event.effectiveDirective),
    );
  });
  await page.route("**/api/v1/profile", (route) =>
    route.fulfill({ status: 401 }),
  );
  for (const path of ["/", "/demo?freeze=1", "/ru", "/en/pricing"]) {
    const response = await page.goto(path, { waitUntil: "networkidle" });
    const headers = response!.headers();
    expect(headers["referrer-policy"]).toBe("no-referrer");
    expect(headers["permissions-policy"]).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    const rules = headers["content-security-policy"]?.split("; ");
    for (const rule of [
      "form-action 'self'",
      "base-uri 'none'",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "object-src 'none'",
      "script-src-attr 'none'",
      "img-src 'self' data: blob:",
    ])
      expect(rules).toContain(rule);
    if (path === "/")
      await expect(page.locator('[data-account="login"]')).toBeVisible();
    if (path.startsWith("/demo"))
      await expect(page.locator('[data-ready="true"]')).toBeVisible();
    if (path === "/ru" || path === "/en/pricing")
      await expect(page.locator("[data-site-theme]")).toBeEnabled();
  }
  expect(violations).toEqual([]);
});
