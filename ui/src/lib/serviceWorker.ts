import { isServer } from "./transport";

/** What registering needs from the window; the real window by default, a stand-in in tests. */
export interface ServiceWorkerHost {
  isSecureContext: boolean;
  protocol: string;
  serviceWorker: Pick<ServiceWorkerContainer, "register"> | undefined;
  server: boolean;
}

function windowHost(): ServiceWorkerHost {
  return {
    isSecureContext: window.isSecureContext,
    protocol: window.location.protocol,
    serviceWorker: "serviceWorker" in navigator ? navigator.serviceWorker : undefined,
    server: isServer(),
  };
}

/**
 * Registers `/sw.js` (spec `web-server` "Faster start over HTTPS"): only in the browser version,
 * only over HTTPS and only where the browser has service workers. The desktop app, a development
 * browser and a plain `http://` home-network address go without one, as before.
 */
export function registerServiceWorker(host: ServiceWorkerHost = windowHost()): boolean {
  if (!host.server || !host.isSecureContext || host.protocol !== "https:") return false;
  if (host.serviceWorker === undefined) return false;
  void host.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .catch(() => undefined);
  return true;
}

/** A network-only check on the public worker, including on HTTP where no worker is registered.
 * An offline or older server gives us no evidence of a new build. */
export async function serverUpdated(
  current: string,
  request: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const response = await request("/sw.js", {
      method: "HEAD",
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    const build = response.headers.get("x-cinevault-build");
    return response.ok && build !== null && build !== current;
  } catch {
    return false;
  }
}

/** An older tab may still hold unsaved edits. Offer a reload without forcing one on upgrade. */
export function watchBrowserBuild(offerReload: () => void): void {
  if (!isServer()) return;
  const build = (window as unknown as Record<string, unknown>).__CINEVAULT_BUILD__;
  if (typeof build !== "string") return;
  const check = async () => {
    if (!(await serverUpdated(build))) return false;
    offerReload();
    return true;
  };
  window.addEventListener("focus", () => void check());
  window.addEventListener("online", () => void check());
  window.addEventListener("vite:preloadError", () => void check());
  navigator.serviceWorker?.addEventListener("controllerchange", () => void check());
  // A reconnect to a restarted server can require a fresh progress snapshot. Keep the existing
  // reset behaviour for an unchanged build, but let the person decide when to upgrade.
  window.addEventListener("cinevault:stream-reset", () => {
    void check().then((changed) => {
      if (!changed) window.location.reload();
    });
  });
  void check();
}
