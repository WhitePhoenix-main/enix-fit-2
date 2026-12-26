// Keep only the two anonymous postbuild snapshots in .local.
// node tests/release/rollback.mjs save 17 | save 18 | check | review
// review compares the immutable Stage 18 snapshot to the local build in memory.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";

const root = join(import.meta.dirname, "../../apps/web");
const archive = (stage) =>
  join(import.meta.dirname, "../../.local/anonymous-web-" + stage + ".json");
const hash = (bytes, format = "hex") =>
  createHash("sha256").update(bytes).digest(format);
const sri = (bytes) => "sha256-" + hash(bytes, "base64");
const shell = "/offline-app.html";
const manifest = "/manifest.webmanifest";
const worker = "/sw.js";
const table = "/shell-assets.js";
const pinned = ["/offline.html", "/icons/carbon-v1-apple-180.png"];
const icon = /^\/icons\/carbon-v\d+-(?:maskable-)?(?:192|512)\.png$/;
const chunk =
  /^\/_next\/static\/(?:chunks\/[\w-]{8,}\.(?:js|css)|media\/[\w-]+\.[\w-]{8,}\.woff2)$/;

function description(source) {
  const raw = /^self\.enixShell = (\{.*\});$/.exec(source.trim());
  assert(raw, "Missing postbuild manifest");
  const { id, files, policy } = JSON.parse(raw[1]);
  assert.equal(id, hash(JSON.stringify({ files, policy })));
  assert.equal(new Map(files).size, files.length);
  for (const [path] of files)
    assert(
      [shell, manifest, "/icon.svg", "/carbon.webp"].includes(path) ||
        chunk.test(path),
      "Unexpected shell file",
    );
  for (const required of [shell, manifest, "/icon.svg", "/carbon.webp"])
    assert(new Map(files).has(required), "Incomplete shell file list");
  return { id, files, policy };
}

function publicFiles(bytes) {
  const meta = JSON.parse(bytes.toString("utf8"));
  for (const key of ["id", "scope", "start_url"]) assert.equal(meta[key], "/");
  assert.equal(meta.name, "Enix Fit");
  assert.equal(meta.display, "standalone");
  assert.deepEqual(
    meta.icons.map((i) => [i.sizes, i.purpose]),
    [
      ["192x192", "any"],
      ["512x512", "any"],
      ["512x512", "maskable"],
    ],
  );
  const urls = meta.icons.map((i) => i.src);
  for (const url of urls) assert(icon.test(url), "Unexpected PWA icon");
  return [...pinned, ...urls];
}

function validate({ build, assets }) {
  const get = (url) => Buffer.from(assets[url], "base64");
  const spec = description(get(table).toString("utf8"));
  const html = get(shell).toString("utf8");
  assert(html.includes('data-account="loading"'));
  assert(!/<form\b|\/api\/|data-account="(?!loading")/i.test(html));
  const publicUrls = publicFiles(get(manifest));
  const publicName = /["'](enix-fit-public-v\d+)["']/.exec(
    get(worker).toString("utf8"),
  )?.[1];
  assert(publicName, "Unexpected public cache name");
  const urls = [
    worker,
    table,
    ...publicUrls,
    ...spec.files.map(([path]) => path),
  ];
  assert.deepEqual(Object.keys(assets).sort(), urls.sort());
  for (const [path, integrity] of spec.files)
    assert.equal(sri(get(path)), integrity, path);
  return {
    ...spec,
    build,
    get,
    publicName,
    name: "enix-fit-shell-" + spec.id,
    publicDigests: Object.fromEntries(
      publicUrls.map((path) => [path, sri(get(path))]),
    ),
    digests: Object.fromEntries(spec.files),
  };
}

function snapshot() {
  const read = (file) => readFileSync(join(root, file));
  const assets = {};
  const build = read(".next/BUILD_ID").toString("utf8").trim();
  assert(
    build &&
      JSON.parse(read(".next/server/app/index.meta")).headers[
        "x-nextjs-prerender"
      ] === "1",
  );
  const index = read("public" + table);
  const { files } = description(index.toString("utf8"));
  for (const [path] of files) {
    const file = path.startsWith("/_next/static/")
      ? ".next/" + path.slice("/_next/".length)
      : path === manifest || path === "/icon.svg"
        ? ".next/server/app" + path + ".body"
        : "public" + path;
    assets[path] = read(file).toString("base64");
  }
  assert.equal(
    assets[shell],
    read(".next/server/app/index.html").toString("base64"),
  );
  const icons = publicFiles(Buffer.from(assets[manifest], "base64"));
  for (const path of [worker, table, ...icons])
    assets[path] = read("public" + path).toString("base64");
  assert.equal(assets[table], index.toString("base64"));
  assert.equal(build, read(".next/BUILD_ID").toString("utf8").trim());
  return { build, assets };
}

function save(stage) {
  const payload = snapshot();
  const { id, build, digests } = validate(payload);
  const sha256 = hash(JSON.stringify(payload));
  writeFileSync(archive(stage), JSON.stringify({ sha256, payload }), {
    flag: "wx",
  });
  console.log({ stage, build, id, files: Object.keys(digests).length, sha256 });
}

function load(stage) {
  const { sha256, payload } = JSON.parse(readFileSync(archive(stage), "utf8"));
  assert.equal(hash(JSON.stringify(payload)), sha256, "Damaged snapshot");
  return validate(payload);
}

const mime = {
  js: "application/javascript",
  css: "text/css",
  html: "text/html; charset=utf-8",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
  woff2: "font/woff2",
  webmanifest: "application/manifest+json",
};

// Read the actual browser cache. Verify keys AND response bytes, including fonts.
async function checkCaches(page, releases, prepared = true) {
  const actual = await page.evaluate(async () => {
    const result = {};
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      const values = {};
      for (const key of await cache.keys()) {
        const url = new URL(key.url);
        if (url.origin !== location.origin || url.search || url.hash)
          throw new Error("Non-local cache entry");
        const response = await cache.match(key);
        const digest = await crypto.subtle.digest(
          "SHA-256",
          await response.arrayBuffer(),
        );
        values[url.pathname] =
          "sha256-" + btoa(String.fromCharCode(...new Uint8Array(digest)));
      }
      result[name] = values;
    }
    return result;
  });
  const expected = {};
  for (const release of releases) {
    expected[release.publicName] = release.publicDigests;
    if (prepared) expected[release.name] = release.digests;
  }
  assert.deepEqual(actual, expected);
}

async function prepare(page) {
  const result = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    return new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve(false), 30000);
      channel.port1.onmessage = ({ data }) => {
        clearTimeout(timer);
        channel.port1.close();
        resolve(data === true);
      };
      reg.active.postMessage("enix:prepare-shell", [channel.port2]);
    });
  });
  assert.equal(result, true);
}

async function changeWorker(page) {
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    const original = reg.active;
    if (
      !original ||
      original !== navigator.serviceWorker.controller ||
      reg.waiting
    )
      throw new Error("Expected one controlling release before update");
    await reg.update();
    const until = Date.now() + 30000;
    while (reg.waiting?.state !== "installed" && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 100));
    if (
      !reg.waiting ||
      reg.waiting.state !== "installed" ||
      reg.waiting.scriptURL !== original.scriptURL ||
      reg.active !== original ||
      navigator.serviceWorker.controller !== original
    )
      throw new Error("Successor must wait for the old client");
  });
}

async function checkOffline(context, origin, release, route) {
  const page = await context.newPage();
  const missing = [];
  page.on("requestfailed", (request) => {
    if (new URL(request.url()).pathname.startsWith("/_next/static/"))
      missing.push(request.resourceType());
  });
  try {
    const response = await page.goto(origin + route);
    assert(
      response?.fromServiceWorker(),
      "Expected an offline worker response",
    );
    assert.equal(response.status(), 200);
    assert.equal(response.headers()["content-security-policy"], release.policy);
    assert.equal(sri(await response.body()), release.digests[shell]);
    await expect(page.locator("[data-account]")).toHaveAttribute(
      "data-account",
      /^(error|login)$/,
    );
    const proof = await page.evaluate(async () => {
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
        ["Manrope Variable", "Roboto Condensed Variable"].map((name) =>
          document.fonts.load('600 18px "' + name + '"', "Дневник Log"),
        ),
      );
      const probes = await Promise.allSettled(
        [
          "/api/v1/profile",
          "/api/v1/training",
          "/api/v1/auth/csrf",
          "/?_rsc=probe",
        ].map((path) => fetch(path, { cache: "no-store" })),
      );
      return [
        fonts.every((group) => group.length > 0),
        (await fetch("/manifest.webmanifest")).ok,
        probes.every((p) => p.status === "rejected"),
        localStorage.getItem("test-shell-context"),
        window.blockedDirectives,
      ];
    });
    assert.deepEqual(proof, [true, true, true, "same-profile", []]);
    assert.deepEqual(missing, []);
  } finally {
    await page.close();
  }
}

async function check(review = false) {
  const old = load(review ? "18" : "17");
  const candidate = review ? validate(snapshot()) : load("18");
  assert.notEqual(old.id, candidate.id, "Use distinct postbuild releases");
  assert.notEqual(
    old.digests[shell],
    candidate.digests[shell],
    "Need distinguishable HTML",
  );
  if (old.publicName === candidate.publicName)
    assert.deepEqual(
      old.publicDigests,
      candidate.publicDigests,
      "Bump the public cache version",
    );
  let live = old;
  let origin = "";
  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (
      request.method !== "GET" ||
      "http://" + request.headers.host !== origin
    ) {
      response.writeHead(403).end();
      return;
    }
    const path = new URL(request.url, origin).pathname;
    if (path === "/api/v1/profile") {
      response.writeHead(401, { "Content-Type": "application/json" }).end("{}");
      return;
    }
    const file = path === "/" ? shell : path;
    if (
      file !== table &&
      file !== worker &&
      !Object.hasOwn(live.digests, file) &&
      !Object.hasOwn(live.publicDigests, file)
    ) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": mime[file.split(".").at(-1)] });
    response.end(live.get(file));
  });
  let browser;
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    origin = "http://127.0.0.1:" + server.address().port;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ serviceWorkers: "allow" });
    context.setDefaultTimeout(30000);
    const problems = [];
    context.on("page", (page) =>
      page.on("pageerror", (e) => problems.push(e.name)),
    );
    await context.addInitScript(() => {
      window.blockedDirectives = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        window.blockedDirectives.push(event.effectiveDirective);
      });
    });
    const online = async () => {
      await context.setOffline(false);
      const page = await context.newPage();
      await page.goto(origin + "/");
      await expect(page.locator('[data-account="login"]')).toBeVisible();
      await page.waitForFunction(
        async () =>
          (await navigator.serviceWorker.getRegistration())?.active?.state ===
          "activated",
      );
      await page.reload();
      await expect(page.locator('[data-account="login"]')).toBeVisible();
      assert.deepEqual(
        await page.evaluate(async () => {
          const reg = await navigator.serviceWorker.ready;
          return [
            reg.scope,
            navigator.serviceWorker.controller?.scriptURL,
            reg.updateViaCache,
          ];
        }),
        [origin + "/", origin + worker, "none"],
      );
      return page;
    };
    const restart = async (target) => {
      assert.equal(context.pages().length, 0);
      await context.setOffline(true);
      // Activation is asynchronous once the final old window closes. Poll with
      // disposable clients, never hold one open while waiting for activation.
      await expect
        .poll(
          async () => {
            const probe = await context.newPage();
            try {
              const response = await probe.goto(origin + "/");
              return (
                response?.fromServiceWorker() &&
                (await probe.evaluate(async () => {
                  const reg = await navigator.serviceWorker.getRegistration();
                  return (
                    reg?.active?.state === "activated" &&
                    !reg.waiting &&
                    !reg.installing
                  );
                }))
              );
            } finally {
              await probe.close();
            }
          },
          { timeout: 30000 },
        )
        .toBe(true);
      for (const route of ["/", "/#workout"])
        await checkOffline(context, origin, target, route);
      const page = await online();
      await checkCaches(page, [target]);
      assert.deepEqual(problems, []);
      console.log("Verified", target.build, target.id);
      return page;
    };
    let active = await online();
    await checkCaches(active, [old], false);
    await active.evaluate(() =>
      localStorage.setItem("test-shell-context", "same-profile"),
    );
    await prepare(active);
    await checkCaches(active, [old]);
    await active.close();
    active = await restart(old);
    for (const next of [candidate, old]) {
      const previous = live;
      live = next;
      await changeWorker(active);
      await checkCaches(active, [previous, next]);
      await context.setOffline(true);
      await checkOffline(context, origin, previous, "/");
      await active.close();
      active = await restart(next);
    }
    await active.close();
    await context.close();
    console.log(
      review
        ? "OK · anonymous PWA 18 → review → 18"
        : "OK · anonymous PWA 17 → 18 → 17",
    );
  } finally {
    try {
      await browser?.close();
    } finally {
      server.close();
      server.closeAllConnections();
    }
  }
}

const [action, stage] = process.argv.slice(2);
if (action === "save" && ["17", "18"].includes(stage)) save(stage);
else if (action === "check" && !stage) await check();
else if (action === "review" && !stage) await check(true);
else throw new Error("Expected save 17, save 18, check or review");
