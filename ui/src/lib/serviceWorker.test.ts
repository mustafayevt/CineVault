import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { registerServiceWorker, serverUpdated } from "./serviceWorker";
import type { ServiceWorkerHost } from "./serviceWorker";

function host(over: Partial<ServiceWorkerHost> = {}) {
  const register = vi.fn(() => Promise.resolve({} as ServiceWorkerRegistration));
  return {
    register,
    host: {
      isSecureContext: true,
      protocol: "https:",
      serviceWorker: { register },
      server: true,
      ...over,
    },
  };
}

describe("registering the service worker", () => {
  it("registers in the browser version over HTTPS", () => {
    const { host: h, register } = host();
    expect(registerServiceWorker(h)).toBe(true);
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
  });

  it("offers to reload an older page only when the server reports a different build", async () => {
    const check = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { headers: { "X-CineVault-Build": "v1" } }))
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(new Response(null, { headers: { "X-CineVault-Build": "v2" } }));
    expect(await serverUpdated("v1", check)).toBe(false);
    expect(await serverUpdated("v1", check)).toBe(false);
    expect(await serverUpdated("v1", check)).toBe(true);
    expect(check).toHaveBeenCalledWith("/sw.js", {
      method: "HEAD",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
  });

  it("does not register over plain HTTP, in the desktop app or without service workers", () => {
    for (const over of [
      { protocol: "http:", isSecureContext: false },
      // `http://localhost` is a secure context, but it is a development address, not HTTPS.
      { protocol: "http:" },
      { server: false },
      { serviceWorker: undefined },
    ]) {
      const { host: h, register } = host(over);
      expect(registerServiceWorker(h), JSON.stringify(over)).toBe(false);
      expect(register).not.toHaveBeenCalled();
    }
  });
});

// ---- the worker itself, run against a small stand-in for the service worker scope -----------

class FakeCache {
  entries = new Map<string, Response>();
  match(request: Request | string) {
    const url = typeof request === "string" ? new URL(request, ORIGIN).href : request.url;
    return Promise.resolve(this.entries.get(url)?.clone());
  }
  put(request: Request, response: Response) {
    this.entries.set(request.url, response);
    return Promise.resolve();
  }
  add(request: Request) {
    return fetchFake(request).then((response) => this.put(request, response));
  }
  keys() {
    return Promise.resolve([...this.entries.keys()].map((url) => new Request(url)));
  }
  delete(request: Request) {
    return Promise.resolve(this.entries.delete(request.url));
  }
}

const ORIGIN = "https://nas.example";
let online = true;
// A network response keeps its basic type when cloned for Cache Storage. The Response
// constructor alone creates a "default" response and drops test property overrides on clone.
function networkResponse(response: Response): Response {
  const clone = response.clone.bind(response);
  return Object.defineProperties(response, {
    type: { value: "basic" },
    clone: { value: () => networkResponse(clone()) },
  });
}

const fetchFake = vi.fn((request: Request) =>
  online
    ? Promise.resolve(
        networkResponse(
          new Response(`body of ${request.url}`, {
            headers: {
              "content-type": request.url.endsWith(".js") ? "text/javascript" : "text/html",
              "cache-control": request.url.endsWith(".js")
                ? "public, max-age=31536000, immutable"
                : "public, max-age=86400",
            },
          }),
        ),
      )
    : Promise.reject(new TypeError("Failed to fetch")),
);

function loadWorker(build = "v1", stores = new Map<string, FakeCache>()) {
  const listeners = new Map<string, (event: unknown) => void>();
  const caches = {
    open: (name: string) => {
      if (!stores.has(name)) stores.set(name, new FakeCache());
      return Promise.resolve(stores.get(name));
    },
    keys: () => Promise.resolve([...stores.keys()]),
    delete: (name: string) => Promise.resolve(stores.delete(name)),
    match: (request: string, options: { cacheName: string }) =>
      stores.get(options.cacheName)?.match(request) ?? Promise.resolve(undefined),
  };
  const self = {
    __CINEVAULT_BUILD__: build,
    location: new URL(`${ORIGIN}/sw.js`),
    addEventListener: (type: string, handler: (event: unknown) => void) =>
      listeners.set(type, handler),
    skipWaiting: () => Promise.resolve(),
    clients: { claim: () => Promise.resolve() },
  };
  const source = readFileSync(resolve(__dirname, "..", "..", "public", "sw.js"), "utf8");
  // Runs the shipped worker file as it is.
  new Function("self", "caches", "fetch", source)(self, caches, fetchFake);

  async function lifecycle(type: "install" | "activate") {
    let wait: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ waitUntil: (promise: Promise<unknown>) => (wait = promise) });
    await wait;
  }
  async function request(
    path: string,
    init: { mode?: string; method?: string } = {},
  ): Promise<Response | null> {
    const request = new Request(`${ORIGIN}${path}`, { method: init.method ?? "GET" });
    Object.defineProperty(request, "mode", { value: init.mode ?? "cors" });
    let answer: Promise<Response> | null = null;
    listeners.get("fetch")?.({
      request,
      respondWith: (value: Promise<Response>) => (answer = value),
    });
    return answer === null ? null : await answer;
  }
  return { stores, lifecycle, request };
}

describe("the service worker", () => {
  it("keeps the hashed build files and serves them when the server is away", async () => {
    online = true;
    const worker = loadWorker();
    await worker.lifecycle("install");
    await worker.lifecycle("activate");
    expect(await (await worker.request("/assets/index-abc12345.js"))?.text()).toBe(
      `body of ${ORIGIN}/assets/index-abc12345.js`,
    );
    online = false;
    expect(await (await worker.request("/assets/index-abc12345.js"))?.text()).toBe(
      `body of ${ORIGIN}/assets/index-abc12345.js`,
    );
  });

  it("does not cache an HTML fallback in place of an old script", async () => {
    online = true;
    const worker = loadWorker();
    const path = "/assets/old-abcdABCD.js";
    fetchFake.mockResolvedValueOnce(
      Object.defineProperty(
        new Response("<html></html>", { headers: { "content-type": "text/html; charset=utf-8" } }),
        "type",
        { value: "basic" },
      ),
    );
    await worker.request(path);
    expect(await (await worker.request(path))?.text()).toBe(`body of ${ORIGIN}${path}`);
  });

  it("evicts HTML cached by an earlier worker at the bundle URL", async () => {
    online = true;
    const worker = loadWorker();
    const path = "/assets/old-abcdABCD.js";
    const previous = new FakeCache();
    previous.entries.set(
      ORIGIN + path,
      new Response("<html></html>", { headers: { "content-type": "text/html" } }),
    );
    worker.stores.set("cinevault-assets-v1", previous);
    expect(await (await worker.request(path))?.text()).toBe(`body of ${ORIGIN}${path}`);
    expect(await previous.entries.get(ORIGIN + path)?.text()).toBe(`body of ${ORIGIN}${path}`);
  });

  it("shows the offline page for a page the server can't answer", async () => {
    online = true;
    const worker = loadWorker();
    await worker.lifecycle("install");
    online = false;
    const page = await worker.request("/movies/42", { mode: "navigate" });
    expect(await page?.text()).toBe(`body of ${ORIGIN}/offline.html`);
  });

  it("leaves pages, commands, images and media to the network and stores none of them", async () => {
    online = true;
    const worker = loadWorker();
    await worker.lifecycle("install");
    expect(await worker.request("/api/invoke", { method: "POST" })).toBeNull();
    expect(await worker.request("/img/0123456789abcdef0123456789abcdef/poster")).toBeNull();
    expect(await worker.request("/media/42/1")).toBeNull();
    expect(await worker.request("/api/stream")).toBeNull();
    const page = await worker.request("/library", { mode: "navigate" });
    expect(await page?.text()).toBe(`body of ${ORIGIN}/library`);
    const stored = [...worker.stores.values()].flatMap((cache) => [...cache.entries.keys()]);
    expect(stored).toEqual([`${ORIGIN}/offline.html`]);
  });

  it("avoids credentialed requests, private responses, query strings and unversioned files", async () => {
    online = true;
    const worker = loadWorker();
    await worker.lifecycle("install");
    expect(fetchFake.mock.lastCall?.[0].credentials).toBe("omit");
    expect(await worker.request("/assets/user.js")).toBeNull();
    expect(await worker.request("/assets/main-01234567.js?user=1")).toBeNull();
    expect(await worker.request("/api/media/1/0")).toBeNull();
    fetchFake.mockResolvedValueOnce(
      Object.defineProperty(
        new Response("private", {
          headers: {
            "content-type": "text/javascript",
            "cache-control": "private, no-store",
          },
        }),
        "type",
        { value: "basic" },
      ),
    );
    await worker.request("/assets/main-01234567.js");
    expect(fetchFake.mock.lastCall?.[0].credentials).toBe("omit");
    expect(worker.stores.get("cinevault-assets-v1")?.entries.size).toBe(0);
  });

  it("replaces the old assets and offline page together after a successful upgrade", async () => {
    online = true;
    const old = loadWorker();
    await old.lifecycle("install");
    await old.request("/assets/first-12345678.js");
    const next = loadWorker("v2", old.stores);
    await next.lifecycle("install");
    expect(next.stores.has("cinevault-offline-v1")).toBe(true);
    await next.lifecycle("activate");
    await next.request("/assets/second-12345678.js");
    expect([...next.stores.keys()].sort()).toEqual(["cinevault-assets-v2", "cinevault-offline-v2"]);
    online = false;
    const page = await next.request("/", { mode: "navigate" });
    expect(await page?.text()).toBe(`body of ${ORIGIN}/offline.html`);
  });

  it("preserves the last offline page if the new server returns a private page at install", async () => {
    online = true;
    const old = loadWorker();
    await old.lifecycle("install");
    const next = loadWorker("v2", old.stores);
    fetchFake.mockResolvedValueOnce(
      new Response("private", {
        headers: { "content-type": "text/html", "cache-control": "private" },
      }),
    );
    await expect(next.lifecycle("install")).rejects.toThrow();
    online = false;
    const page = await old.request("/", { mode: "navigate" });
    expect(await page?.text()).toBe(`body of ${ORIGIN}/offline.html`);
  });

  it("drops the files of old builds once there are many", async () => {
    online = true;
    const worker = loadWorker();
    for (let n = 0; n < 90; n += 1)
      await worker.request(`/assets/chunk-${String(n).padStart(8, "0")}.js`);
    const assets = worker.stores.get("cinevault-assets-v1");
    expect(assets?.entries.size).toBe(80);
    expect(assets?.entries.has(`${ORIGIN}/assets/chunk-00000000.js`)).toBe(false);
    expect(assets?.entries.has(`${ORIGIN}/assets/chunk-00000089.js`)).toBe(true);
  });

  it("removes caches of an earlier worker version when it takes over", async () => {
    online = true;
    const worker = loadWorker();
    worker.stores.set("cinevault-assets-v0", new FakeCache());
    await worker.lifecycle("install");
    await worker.lifecycle("activate");
    expect(worker.stores.has("cinevault-assets-v0")).toBe(false);
    expect(worker.stores.has("cinevault-offline-v1")).toBe(true);
  });
});
