const SERVICE_WORKER_URL = "./sw.js";
const SERVICE_WORKER_SCOPE = "./";

function registerServiceWorker(): void {
  if (location.pathname.startsWith("/hosted/")) return;
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;

  void navigator.serviceWorker
    .register(SERVICE_WORKER_URL, {
      scope: SERVICE_WORKER_SCOPE,
      updateViaCache: "none",
    })
    .catch(() => undefined);
}

// This module can be evaluated after the window load event when it is loaded
// lazily or the page is busy, so a load listener alone may never run.
if (document.readyState === "complete") registerServiceWorker();
else window.addEventListener("load", registerServiceWorker, { once: true });
