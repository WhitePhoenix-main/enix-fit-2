// node tests/docs/review.mjs [--complete] — локальная галерея, без web и API.
import { strict as assert } from "node:assert";
import { mkdir, realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import sharp from "sharp";

const qa = await realpath(resolve(import.meta.dirname, "../../docs/qa"));
const base = resolve(qa, "review");
const url = pathToFileURL(resolve(base, "index.html")).href;
const viewports = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
];
const originals = new Map();
async function size(name) {
  if (!originals.has(name)) {
    assert.match(name, /^(?:\.\.\/)?(?:[\w-]+\/)*[\w.-]+\.webp$/);
    const file = await realpath(resolve(base, name));
    const path = relative(qa, file);
    assert(!isAbsolute(path) && !path.startsWith(".." + sep), name);
    const { format, width, height } = await sharp(file).metadata();
    assert.equal(format, "webp", name);
    originals.set(name, [width, height]);
  }
  return originals.get(name);
}

async function validate({ pairs, homes }) {
  const ids = new Set(["homes", "homes-desktop"]);
  assert(pairs.length > 0, "Добавьте снимки в docs/qa/review/shots.js");
  for (const row of pairs) {
    assert.match(row.id, /^[a-z0-9-]+$/);
    assert(!ids.has(row.id), row.id);
    ids.add(row.id);
    assert.match(row.stage, /^R0[0-8]$/);
    for (const field of [row.title, row.note])
      assert(
        Array.isArray(field) &&
          field.length === 2 &&
          field.every((s) => typeof s === "string" && s.trim()),
        row.id,
      );
    const after = await size(row.after);
    if (row.before) {
      const before = await size(row.before);
      if (row.differentSize) {
        assert.equal(row.stage, "R00", row.id);
        assert.notDeepEqual(before, after, row.id);
      } else assert.deepEqual(before, after, row.id);
    }
    for (const [image, full] of [
      [row.before, row.fullBefore],
      [row.after, row.fullAfter],
    ]) {
      if (!image) {
        assert(!full, row.id);
        continue;
      }
      const [width, height] = await size(image);
      const pixels = image.match(/-(\d+)x(\d+)(?:-([\d.]+)x)?(?:-|\.webp)/);
      if (pixels) {
        const dpr = Number(pixels[3] ?? 1);
        assert.deepEqual(
          [width, height],
          pixels.slice(1, 3).map((n) => Math.round(Number(n) * dpr)),
          image,
        );
      }
      if (image === row.after || !row.differentSize) {
        const viewport = viewports.find(([w]) =>
          image.endsWith("-" + w + ".webp"),
        );
        if (viewport) assert.deepEqual([width, height], viewport, image);
      }
      if (full) {
        const [w, h] = await size(full);
        assert(w === width && h >= height, full);
      }
    }
  }
  if (homes.length || process.argv.includes("--complete")) {
    assert.deepEqual(
      homes.map((home) => home.id),
      ["a", "b", "c"],
    );
    assert.equal(
      new Set(homes.flatMap((home) => [home.phone, home.desktop])).size,
      6,
    );
    for (const home of homes) {
      assert.deepEqual(await size(home.phone), [390, 844]);
      assert.deepEqual(await size(home.desktop), [1440, 900]);
    }
  }
}

const errors = [];
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    locale: "ru",
    reducedMotion: "reduce",
    colorScheme: "dark",
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("requestfailed", (request) => errors.push(request.url()));
  await context.route(/^https?:/, (route) => {
    errors.push(route.request().url());
    return route.abort();
  });
  await page.goto(url);
  const data = await page.evaluate(() => window.enixReview);
  await validate(data);
  const cases = data.pairs.map((row) => ({
    id: row.id,
    images: [row.before, row.after].filter(Boolean),
    full: [row.fullBefore, row.fullAfter].filter(Boolean),
  }));
  if (data.homes.length)
    for (const [id, key] of [
      ["homes", "phone"],
      ["homes-desktop", "desktop"],
    ])
      cases.push({ id, images: data.homes.map((row) => row[key]), full: [] });

  if (process.argv.includes("--complete")) {
    const flow = data.pairs.filter((row) => row.id.startsWith("pilot-"));
    assert.equal(flow.length, 13);
    const pounds = data.pairs.filter((row) => row.id.startsWith("pounds-"));
    assert.deepEqual(
      pounds.map((row) => row.id),
      flow.map((row) => row.id.replace("pilot-", "pounds-")),
    );
    for (const [i, step] of pounds.entries()) {
      assert.notEqual(step.after, flow[i].after);
      assert.deepEqual(await size(step.after), [390, 844]);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const target = flow[8];
    await page.goto(url + "#" + target.id);
    await page.locator('main[data-view="' + target.id + '"]').waitFor();
    const active = page.locator("#cases a[aria-current]");
    assert.equal(
      await active.evaluate((a) => {
        const box = a.getBoundingClientRect();
        const nav = a.parentElement.getBoundingClientRect();
        return (
          box.top >= nav.top && box.bottom <= Math.min(nav.bottom, innerHeight)
        );
      }),
      true,
      "Прямая ссылка открывает видимый пункт сценария",
    );
    const walkthrough = async (item) => {
      await page.locator('main[data-view="' + item.id + '"]').waitFor();
      assert.equal(await page.locator("#note").textContent(), item.note[0]);
      assert.equal(await page.locator("#pick").inputValue(), item.id);
      assert.equal(
        await page.locator("#cases a[aria-current]").getAttribute("href"),
        "#" + item.id,
      );
      assert.equal(
        await page.locator("#position").textContent(),
        Number(item.id.split("-")[1]) + " / 13",
      );
      assert.equal(
        await page.locator("figure img").last().getAttribute("src"),
        item.after,
      );
    };
    await page.locator("#pounds").press("Enter");
    await walkthrough(pounds[8]);
    await page.locator("#next").press("Enter");
    await walkthrough(pounds[9]);
    await page.locator("#kilograms").press("Enter");
    await walkthrough(flow[9]);
    await page.locator("#prev").press("Enter");
    await page.locator('main[data-view="' + target.id + '"]').waitFor();
    await page.locator("#changes").press("Enter");
    await page.locator('main[data-view="' + cases[0].id + '"]').waitFor();
    await page.locator("#stage").selectOption("R08");
    await page.locator('main[data-view="sync-choose"]').waitFor();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator("#flow").press("Enter");
    await page.locator('main[data-view="' + flow[0].id + '"]').waitFor();
    await page.locator("#pick").selectOption(flow[12].id);
    await page.locator('main[data-view="' + flow[12].id + '"]').waitFor();
    await page.locator("#pounds").press("Enter");
    await walkthrough(pounds[12]);
    await page.locator("#pick").selectOption(pounds[0].id);
    await walkthrough(pounds[0]);
    await page.locator("#kilograms").press("Enter");
    await walkthrough(flow[0]);
    await page.locator("#changes").press("Enter");
    await page.locator('main[data-view="sync-choose"]').waitFor();
  }
  let views = 0;
  for (const lang of ["ru", "en"]) {
    if (lang === "en") await page.locator("#language").press("Enter");
    for (const theme of ["dark", "light"]) {
      const html = page.locator("html");
      if ((await html.getAttribute("data-theme")) !== theme)
        await page.locator("#theme").press("Space");
      assert.equal(await html.getAttribute("lang"), lang);
      assert.equal(await html.getAttribute("data-theme"), theme);
      for (const [width, height] of viewports) {
        await page.setViewportSize({ width, height });
        for (const { id, images, full } of cases) {
          await page.evaluate((id) => {
            location.hash = id;
          }, id);
          await page.locator('main[data-view="' + id + '"]').waitFor();
          const current = await page.evaluate(async () => {
            const shots = [...document.querySelectorAll("figure img")];
            await Promise.all(shots.map((img) => img.decode()));
            const root = document.documentElement;
            const issues = [
              ...document.querySelectorAll(
                "h1, h2, p, a, button, figcaption, select",
              ),
            ]
              .filter((el) => {
                if (!el.getClientRects().length) return false;
                const rect = el.getBoundingClientRect();
                return (
                  rect.left < -1 ||
                  rect.right > root.clientWidth + 1 ||
                  rect.height < (el.matches("button,a,select") ? 43 : 0) ||
                  (el.localName !== "select" &&
                    el.scrollWidth > el.clientWidth + 1)
                );
              })
              .map((el) => el.outerHTML.slice(0, 120));
            for (const tag of document.querySelectorAll("#cases span"))
              if (tag.offsetHeight > 24) issues.push("stage code wraps");
            if (root.scrollWidth > root.clientWidth) issues.push("document");
            return {
              issues,
              sources: shots.map((img) => [
                img.getAttribute("src"),
                img.closest("a").getAttribute("href"),
                !!img.alt,
                img.naturalWidth,
                img.naturalHeight,
              ]),
              full: [...document.querySelectorAll("figure [data-full]")].map(
                (a) => a.getAttribute("href"),
              ),
            };
          });
          const label = [id, lang, theme, width].join("-");
          assert.deepEqual(current.issues, [], label);
          assert.deepEqual(current.full, full, label);
          assert.deepEqual(
            current.sources,
            images.map((name) => [name, name, true, ...originals.get(name)]),
            label,
          );
          if (width < 680 && images.length === 2) {
            assert.equal(
              await page.locator("figure:visible img").getAttribute("src"),
              images[1],
              label,
            );
            await page.locator("#before").press("Space");
            assert.equal(
              await page.locator("figure:visible img").getAttribute("src"),
              images[0],
              label,
            );
            await page.locator("#after").press("Enter");
            assert.equal(
              await page.locator("figure:visible img").getAttribute("src"),
              images[1],
              label,
            );
          }
          views++;
          if (
            [390, 1440].includes(width) &&
            [cases[0].id, "homes", "pounds-09-applied"].includes(id)
          ) {
            const { violations } = await new AxeBuilder({ page })
              .withTags([
                "wcag2a",
                "wcag2aa",
                "wcag21a",
                "wcag21aa",
                "wcag22aa",
              ])
              .analyze();
            assert.deepEqual(
              violations.flatMap((v) =>
                v.nodes.map((n) => [v.id, n.target, n.failureSummary]),
              ),
              [],
              label,
            );
          }
          if (
            process.env.ENIX_SHOTS === "1" &&
            [390, 1440].includes(width) &&
            [
              cases[0].id,
              "homes",
              "homes-desktop",
              "pilot-09-applied",
              "pounds-09-applied",
            ].includes(id)
          ) {
            const dir = resolve(qa, "../../.local/review-gallery");
            await mkdir(dir, { recursive: true });
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.screenshot({ path: resolve(dir, label + ".png") });
          }
        }
      }
    }
  }

  // Отдельно проверяем управление без мыши и возврат фокуса из оригинала.
  await page.goto(url + "#" + cases[0].id);
  await page.locator('main[data-view="' + cases[0].id + '"]').waitFor();
  if (data.pairs.length > 1) {
    const link = page.locator('#cases a[href="#' + cases[1].id + '"]');
    await link.press("Enter");
    await page.locator('main[data-view="' + cases[1].id + '"]').waitFor();
    assert.equal(await link.getAttribute("aria-current"), "page");
    await page.setViewportSize({ width: 360, height: 800 });
    await page.locator("#pick").selectOption(cases[0].id);
    await page.locator('main[data-view="' + cases[0].id + '"]').waitFor();
  }
  await page.setViewportSize({ width: 360, height: 800 });
  if (cases[0].images.length === 2)
    await page.locator("#before").press("Space");
  const link = page.locator("figure [data-original]").first();
  await link.press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  assert.equal(
    await dialog.locator("a").getAttribute("href"),
    cases[0].images[0],
  );
  const natural = await dialog.locator("img").evaluate(async (img) => {
    await img.decode();
    return img.width === img.naturalWidth && img.height === img.naturalHeight;
  });
  assert(natural, "Оригинал открывается без масштабирования");
  await dialog.locator("#fit").press("Space");
  assert(
    await dialog
      .locator("#frame")
      .evaluate(
        (el) =>
          el.scrollHeight === el.clientHeight &&
          el.scrollWidth === el.clientWidth,
      ),
  );
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert(await link.evaluate((el) => el === document.activeElement));
  const withFull = cases.find((row) => row.full.length);
  if (withFull) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url + "#" + withFull.id);
    await page.locator('main[data-view="' + withFull.id + '"]').waitFor();
    await page.locator("figure [data-full]").first().press("Enter");
    await dialog.waitFor();
    assert.equal(
      await dialog.locator("a").getAttribute("href"),
      withFull.full[0],
    );
    assert.deepEqual(
      await dialog.locator("img").evaluate(async (img) => {
        await img.decode();
        return [img.width, img.height];
      }),
      originals.get(withFull.full[0]),
    );
    await dialog.locator("#close").press("Space");
    await dialog.waitFor({ state: "hidden" });
    await page.goto(url + "#" + cases[0].id);
    await page.locator('main[data-view="' + cases[0].id + '"]').waitFor();
  }
  if (data.homes.length) {
    await page.locator("#options").press("Enter");
    await page.locator('main[data-view="homes"]').waitFor();
    await page.locator("#desktop").press("Enter");
    await page.locator('main[data-view="homes-desktop"]').waitFor();
    await page.locator("#changes").press("Enter");
    await page.locator('main[data-view="' + cases[0].id + '"]').waitFor();
  }
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      cases: cases.length,
      views,
      originals: originals.size,
      external: 0,
    }),
  );
} finally {
  await browser.close();
}
