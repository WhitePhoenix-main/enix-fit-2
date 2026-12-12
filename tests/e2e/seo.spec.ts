import { expect, test, type Page } from "@playwright/test";

const publicOrigin = "http://127.0.0.1:3000";
const locales = { ru: "ru_RU", en: "en_US" } as const;
const paths = ["", "/features", "/pricing", "/trainers", "/help", "/legal"];
const pages = (["ru", "en"] as const).flatMap((language) =>
  paths.map((suffix) => ({ language, suffix, path: `/${language}${suffix}` })),
);

test.use({ serviceWorkers: "block" });

test.beforeEach(({ baseURL }) => {
  const url = new URL(baseURL ?? publicOrigin);
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(url.hostname);
});

async function guardConnections(page: Page, baseURL: string | undefined) {
  const origin = new URL(baseURL ?? publicOrigin).origin;
  const blocked: string[] = [];
  await page.context().route("**/*", (route) => {
    const target = new URL(route.request().url());
    const api = /^\/api(?:\/|$)/i.test(target.pathname);
    if (target.origin === origin && !api) return route.continue();
    blocked.push(api ? "API" : `external ${route.request().resourceType()}`);
    return route.abort("blockedbyclient");
  });
  await page.context().routeWebSocket(/.*/, (socket) => {
    blocked.push("WebSocket");
    return socket.close();
  });
  return blocked;
}

function unique(seen: Map<string, string>, value: string, path: string) {
  const key = value.trim().replace(/\s+/g, " ").toLowerCase();
  expect(key).not.toBe("");
  expect(seen.get(key), `Duplicate metadata on ${path}`).toBeUndefined();
  seen.set(key, path);
}

test.describe("Public HTML without JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("all twelve pages have unique localized metadata and reciprocal alternates", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const blocked = await guardConnections(page, baseURL);
    const titles = new Map<string, string>();
    const descriptions = new Map<string, string>();
    for (const { language, suffix, path } of pages) {
      await test.step(path, async () => {
        const response = await page.goto(path);
        expect(response?.request().redirectedFrom()).toBeNull();
        expect(response?.status()).toBe(200);
        expect(response?.headers()["content-type"]).toMatch(/^text\/html\b/i);
        await expect(page.locator("html")).toHaveAttribute("lang", language);
        const heading = page.locator("h1");
        await expect(heading).toHaveCount(1);
        await expect(heading).toBeVisible();
        await expect(heading).toHaveText(/\S/);

        const head = page.locator("head");
        await expect(head.locator("title")).toHaveCount(1);
        const title = await page.title();
        const description =
          (await head
            .locator('meta[name="description"]')
            .getAttribute("content")) ?? "";
        unique(titles, title, path);
        unique(descriptions, description, path);
        const robots = head.locator('meta[name="robots"]');
        await expect(robots).toHaveAttribute("content", /\bnoindex\b/i);
        await expect(robots).not.toHaveAttribute("content", /\bindex\b/i);

        const canonical = publicOrigin + path;
        await expect(head.locator('link[rel="canonical"]')).toHaveAttribute(
          "href",
          canonical,
        );
        for (const other of Object.keys(locales)) {
          await expect(
            head.locator(`link[rel="alternate"][hreflang="${other}"]`),
          ).toHaveAttribute("href", `${publicOrigin}/${other}${suffix}`);
        }
        for (const [property, value] of Object.entries({
          title,
          description,
          url: canonical,
          locale: locales[language],
        })) {
          await expect(
            head.locator(`meta[property="og:${property}"]`),
          ).toHaveAttribute("content", value);
        }
        const hints = await head
          .locator('link[rel~="preconnect"], link[rel~="dns-prefetch"]')
          .evaluateAll((links: HTMLLinkElement[]) =>
            links.some((link) => new URL(link.href).origin !== location.origin),
          );
        expect(hints).toBe(false);
        expect(blocked).toEqual([]);
      });
    }
  });

  test("unsupported routes return real 404s and robots.txt blocks crawling", async ({
    request,
  }) => {
    for (const path of [
      "/fr",
      "/fr/features",
      "/ru/unknown-page",
      "/en/unknown-page",
    ]) {
      const result = await request.get(path, { maxRedirects: 0 });
      expect(result.status(), path).toBe(404);
    }
    const result = await request.get("/robots.txt", { maxRedirects: 0 });
    expect(result.status()).toBe(200);
    expect(result.headers()["content-type"]).toMatch(/^text\/plain\b/i);
    const rules = await result.text();
    expect(rules).toMatch(/^User-agent:\s*\*\s*$/im);
    expect(rules).toMatch(/^Disallow:\s*\/\s*$/im);
  });
});

test("public pages stay independent of the API and third parties after hydration", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const blocked = await guardConnections(page, baseURL);
  for (const { path } of pages) {
    await test.step(path, async () => {
      const response = await page.goto(path, { waitUntil: "networkidle" });
      expect(response?.status()).toBe(200);
      expect(blocked).toEqual([]);
    });
  }
});
