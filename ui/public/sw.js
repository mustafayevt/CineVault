// The server stamps the worker and browser shell with the same public build id. This makes
// a new interface an actual worker update even when this source file itself hasn't changed.
const BUILD = self.__CINEVAULT_BUILD__ ?? "dev";
const CACHE = `cinevault-assets-${BUILD}`;
const OFFLINE = `cinevault-offline-${BUILD}`;
const OFFLINE_PAGE = new URL("/offline.html", self.location.origin).href;
const MAX_ASSETS = 80;

// Reconstruct public requests from the URL alone. Neither a session nor a caller's headers
// should reach the stored request. A redirected sign-in document is never an offline page.
function publicFile(url) {
  return new Request(url, { credentials: "omit", redirect: "error", cache: "reload" });
}

function isPublic(response) {
  const policy = response.headers.get("cache-control") ?? "";
  return (
    response.status === 200 &&
    response.type === "basic" &&
    !response.redirected &&
    /\bpublic\b/i.test(policy) &&
    !/\b(private|no-store)\b/i.test(policy)
  );
}

async function installOfflinePage() {
  const request = publicFile(OFFLINE_PAGE);
  const page = await fetch(request);
  if (!isPublic(page) || !/^text\/html\b/i.test(page.headers.get("content-type") ?? "")) {
    throw new Error("The offline page is unavailable.");
  }
  const cache = await caches.open(OFFLINE);
  await cache.put(request, page);
  await self.skipWaiting();
}

self.addEventListener("install", (event) => event.waitUntil(installOfflinePage()));

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter(
              (name) =>
                /^cinevault-(assets|offline)-/.test(name) && name !== CACHE && name !== OFFLINE,
            )
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  await Promise.all(
    keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((key) => cache.delete(key)),
  );
}

// Only the JS, CSS and fonts emitted with a content hash by Vite. Check both the type
// and the server's cache policy in case a missing bundle fell back to an HTML page.
function isAsset(response) {
  return (
    isPublic(response) &&
    /\bimmutable\b/i.test(response.headers.get("cache-control") ?? "") &&
    /^(?:text\/(?:javascript|css)|application\/javascript|font\/woff2?)\b/i.test(
      response.headers.get("content-type") ?? "",
    )
  );
}

async function fromCacheFirst(url) {
  const request = publicFile(url);
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit && isAsset(hit)) return hit;
  if (hit) await cache.delete(request);
  const answer = await fetch(request);
  if (isAsset(answer)) {
    try {
      await cache.put(request, answer.clone());
      await trim(cache);
    } catch {
      // A full cache must not prevent a successful network response from reaching the page.
    }
  }
  return answer;
}

async function pageOrOffline(request) {
  try {
    return await fetch(request);
  } catch {
    const offline = await caches.match(OFFLINE_PAGE, { cacheName: OFFLINE });
    return offline ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    !url.search &&
    !request.headers.has("authorization") &&
    !request.headers.has("range") &&
    /^\/assets\/[\w.-]+-[\w-]{8}\.(?:js|css|woff2?)$/.test(url.pathname)
  ) {
    event.respondWith(fromCacheFirst(url.href));
  } else if (request.mode === "navigate") {
    event.respondWith(pageOrOffline(request));
  }
  // Everything else (commands, streams, images, media) goes to the network untouched.
});
