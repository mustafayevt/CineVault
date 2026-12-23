// Installs the browser transport before any module reads `isTauri()` (server mode only).
import "./lib/ipc";

// A command that finds the session gone sends the user back to sign in.
window.addEventListener("cinevault:signed-out", () => {
  if (window.location.pathname !== "/login") {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.assign(`/login?next=${next}`);
  }
});

import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { BrowserPlayer } from "./features/playback/BrowserPlayer";
import { FolderPickerHost } from "./features/pickers/FolderPickerHost";
import { queryClient } from "./queryClient";
import { applyBootZoom } from "./features/settings/zoom";
import { prepareLanguage } from "./features/settings/localeSettings";
import { showToast } from "./features/toasts/toastStore";
import { t } from "./i18n/catalog";
import { registerServiceWorker, watchBrowserBuild } from "./lib/serviceWorker";
import { router } from "./router";
import "./styles/index.css";

// The last session's zoom, before the first screen is drawn.
applyBootZoom();

// The browser version over HTTPS starts from its stored build files and says when it is offline.
registerServiceWorker();
watchBrowserBuild(() => {
  showToast({
    message: t("browser.updated"),
    duration: null,
    action: { label: t("browser.reload"), onClick: () => window.location.reload() },
  });
});

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root is missing from index.html");
}

const root = createRoot(container);
void prepareLanguage().then(() =>
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <FolderPickerHost />
        <BrowserPlayer />
      </QueryClientProvider>
    </StrictMode>,
  ),
);
