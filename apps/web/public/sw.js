// Bump the cache version whenever a resource or install policy changes.
const CACHE = "enix-fit-public-v1";
const OFFLINE = "/offline.html";
const assets = new Map([
  [OFFLINE, "sha256-9SLMviexy41kOstFQlKI/pPBBzsINObcs1Q7zXqI1mI="],
  [
    "/icons/carbon-v1-192.png",
    "sha256-9cPi98Vd1DoKvgZPWu8/VhlWABOv7VmpwcjWnLyktKA=",
  ],
  [
    "/icons/carbon-v1-512.png",
    "sha256-vOQqXIQILQFmq/qLLTUvqgxnHQrFxVQmtzQ9dxSMTL0=",
  ],
  [
    "/icons/carbon-v1-maskable-512.png",
    "sha256-f44VKTq/zzsL8pxTHH4medi5gZSeNDOJnSetmoWuZbk=",
  ],
  [
    "/icons/carbon-v1-apple-180.png",
    "sha256-bjzyLA+IhLE1b9/A+b905H2ACMyrMGN2gZ+C2kfDhzQ=",
  ],
]);

self.addEventListener("install", (event) => {
  const requests = Array.from(
    assets,
    ([url, integrity]) =>
      new Request(url, {
        integrity,
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
        mode: "same-origin",
        referrerPolicy: "no-referrer",
      }),
  );
  // Only install this release if every static file matches its pinned digest.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener("activate", (event) => {
  // Keep the previous worker and its cache until all its clients have closed.
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) => /^enix-fit-public-v\d+$/.test(key) && key !== CACHE,
            )
            .map((key) => caches.delete(key)),
        ),
      ),
  );
});

async function readAsset(path) {
  return caches.match(path, { cacheName: CACHE });
}

async function navigate(request) {
  try {
    return await fetch(request, { cache: "no-store" });
  } catch {
    return (await readAsset(OFFLINE)) ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    request.headers.has("Authorization") ||
    request.headers.has("Range")
  )
    return;

  if (!url.search && assets.has(url.pathname)) {
    event.respondWith(
      readAsset(url.pathname).then((hit) => hit ?? fetch(request)),
    );
  } else if (
    request.mode === "navigate" &&
    ["/", "/demo", "/status"].includes(url.pathname)
  ) {
    event.respondWith(navigate(request));
  }
  // No catch-all handler. API, authentication, profiles and RSC never enter this cache.
});
