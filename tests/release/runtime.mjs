// Windows smoke test of the minimal runtime file set in Dockerfile.web.
// Uses already cached npm packages only. Never starts Docker or sends user requests.
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, basename, resolve } from "node:path";
import assert from "node:assert/strict";
import { createServer } from "node:net";

const npm = join(dirname(process.execPath), "node_modules/npm/bin/npm-cli.js");
assert(
  process.platform === "win32" && existsSync(npm),
  "Requires Windows Node with bundled npm",
);
const temp = realpathSync(tmpdir());
const root = mkdtempSync(join(temp, "enix-fit-runtime-"));
const web = join(root, "apps/web");
const prefix = "apps/web/.next/";
const copy = (path) =>
  cpSync(resolve(path), join(root, path), {
    recursive: true,
    force: false,
    errorOnExist: true,
  });
const env = {
  NEXT_TELEMETRY_DISABLED: "1",
  NODE_ENV: "production",
  npm_config_offline: "true",
};
for (const key of [
  "PATH",
  "SystemRoot",
  "USERPROFILE",
  "LOCALAPPDATA",
  "APPDATA",
  "TEMP",
  "TMP",
  "PATHEXT",
  "COMSPEC",
])
  if (process.env[key]) env[key] = process.env[key];
env.npm_config_userconfig = join(root, "empty.npmrc");
let server;
try {
  assert.equal(realpathSync(root), root);
  writeFileSync(env.npm_config_userconfig, "", { flag: "wx" });
  for (const path of [
    "package.json",
    "package-lock.json",
    "apps/web/package.json",
    "packages/api-client/package.json",
    "packages/i18n/package.json",
    "packages/ui/package.json",
  ])
    copy(path);
  execFileSync(
    process.execPath,
    [
      npm,
      "ci",
      "--omit=dev",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
    ],
    { cwd: root, env, stdio: "pipe", windowsHide: true, timeout: 90000 },
  );
  for (const path of [
    "apps/web/next.config.ts",
    "apps/web/public",
    prefix + "server",
    prefix + "static",
  ])
    copy(path);
  for (const dirent of readdirSync(prefix, { withFileTypes: true }))
    if (dirent.isFile() && /^(?:BUILD_ID|.*\.(?:json|js))$/.test(dirent.name))
      copy(prefix + dirent.name);
  const local = createServer();
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  const { port } = local.address();
  await new Promise((resolve) => local.close(resolve));
  server = spawn(
    process.execPath,
    [
      "../../node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(port),
    ],
    { cwd: web, env, windowsHide: true, stdio: "ignore" },
  );
  const paths = [
    "/",
    "/ru",
    "/en",
    "/demo?concept=carbon",
    "/manifest.webmanifest",
    "/shell-assets.js",
    "/sw.js",
    "/offline-app.html",
  ];
  const origin = "http://127.0.0.1:" + port;
  let ready = false;
  for (let n = 0; n < 100; n++) {
    if (server.exitCode !== null) break;
    try {
      const probe = await fetch(origin + "/ru", {
        signal: AbortSignal.timeout(2000),
        redirect: "error",
      });
      await probe.arrayBuffer();
      ready = probe.ok;
    } catch {}
    if (ready) break;
    await delay(150);
  }
  assert(ready, "Next failed to start");
  for (const path of paths) {
    const res = await fetch(origin + path, {
      signal: AbortSignal.timeout(6000),
      redirect: "error",
    });
    assert.equal(res.status, 200, path);
    const body = await res.text();
    assert(body.length > 100, path);
    if (path === "/" || path === "/offline-app.html")
      assert(body.includes('data-account="loading"'));
    if (path === "/ru" || path === "/en")
      assert(body.includes('lang="' + path.slice(1) + '"'));
  }
  console.log(
    JSON.stringify({
      platform: process.platform,
      node: process.version,
      productionDependencies: true,
      paths: paths.length,
      result: "passed",
    }),
  );
} catch (error) {
  console.error(
    JSON.stringify({
      result: "failed",
      error: error.name,
      stage: server ? "runtime" : "prepare",
      code: String(error.stderr ?? "").includes("ENOTCACHED")
        ? "npm-cache"
        : (error.code ?? error.status ?? null),
    }),
  );
  process.exitCode = 1;
} finally {
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const close = once(server, "close");
    server.kill();
    await close;
  }
  assert(
    dirname(root) === temp &&
      /^enix-fit-runtime-[a-zA-Z0-9]{6}$/.test(basename(root)) &&
      !lstatSync(root).isSymbolicLink() &&
      realpathSync(root) === root,
  );
  rmSync(root, { recursive: true, maxRetries: 3, retryDelay: 200 });
}
