// Called only after next build. Never request a page from a live application.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(join(root, file));
const digest = (data) =>
  "sha256-" + createHash("sha256").update(data).digest("base64");
const html = read(".next/server/app/index.html").toString("utf8");
const meta = JSON.parse(read(".next/server/app/index.meta").toString("utf8"));
if (
  meta.headers?.["x-nextjs-prerender"] !== "1" ||
  !html.includes('data-account="loading"') ||
  /<form\b|\/api\/|data-account="(?!loading")/i.test(html)
)
  throw new Error("Expected an anonymous, statically rendered loading page");

const scripts = Array.from(
  html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi),
  ([, body]) => body.replace(/\r\n?/g, "\n"),
).filter(Boolean);
if (!scripts.length) throw new Error("Missing Next.js bootstrap");
const hashes = [...new Set(scripts.map((body) => "'" + digest(body) + "'"))];
const policy = [
  "default-src 'none'",
  "script-src 'self' " + hashes.join(" "),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join("; ");

const files = new Map([
  ["/offline-app.html", digest(html)],
  [
    "/manifest.webmanifest",
    digest(read(".next/server/app/manifest.webmanifest.body")),
  ],
  ["/icon.svg", digest(read(".next/server/app/icon.svg.body"))],
  ["/carbon.webp", digest(read("public/carbon.webp"))],
]);
const chunks = new Set();
function discover(text) {
  for (const [, file] of text.matchAll(
    /\bstatic\/chunks\/([\w-]{8,}\.(?:js|css))\b/g,
  ))
    chunks.add("/_next/static/chunks/" + file);
}
discover(html);
for (const [, path] of html.matchAll(
  /(?:src|href)="([^"]+\.(?:js|css)(?:\?[^"]*)?)"/g,
)) {
  if (!chunks.has(path))
    throw new Error("Unrecognized shell script or stylesheet");
}
// Follow references from this entry point only, including any lazy chunks.
for (const path of chunks) {
  const content = read(".next/" + path.slice("/_next/".length));
  files.set(path, digest(content));
  const source = content.toString("utf8");
  discover(source);
  if (!path.endsWith(".css")) continue;
  for (const [, resource] of source.matchAll(
    /url\(\s*["']?([^"')\s]+)["']?\s*\)/g,
  )) {
    if (resource === "/carbon.webp" || resource.startsWith("data:")) continue;
    const url = new URL(resource, "https://shell.invalid" + path);
    if (
      url.origin !== "https://shell.invalid" ||
      url.search ||
      url.hash ||
      !/^\/_next\/static\/media\/[\w-]+\.[\w-]{8,}\.woff2$/.test(url.pathname)
    )
      throw new Error("Unrecognized shell stylesheet dependency");
    files.set(
      url.pathname,
      digest(read(".next/" + url.pathname.slice("/_next/".length))),
    );
  }
}
for (const ext of [".js", ".css", ".woff2"]) {
  if (![...files.keys()].some((path) => path.endsWith(ext)))
    throw new Error("Incomplete shell, missing " + ext);
}
const manifest = { files: [...files], policy };
const id = createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
writeFileSync(join(root, "public/offline-app.html"), html);
writeFileSync(
  join(root, "public/shell-assets.js"),
  "self.enixShell = " + JSON.stringify({ id, ...manifest }) + ";\n",
);
console.log("Prepared public offline shell (" + files.size + " resources)");
