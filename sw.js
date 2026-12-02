/* Calcul Taxes Québec — service worker (offline-ready, cache-first for assets) */
const CACHE = "ctq-v13";
const ASSETS = [
  "/",
  "/calcul-taxe-inverse-quebec/",
  "/calcul-salaire-net-quebec/",
  "/calcul-taxe-de-bienvenue-quebec/",
  "/reverse-tax-calculator-quebec/",
  "/quebec-income-tax-calculator/",
  "/quebec-welcome-tax-calculator/",
  "/quebec-tax-calculator/",
  "/taux-tps-tvq-quebec/",
  "/calcul-paie-net-quebec/",
  "/calcul-impot-quebec/",
  "/tranches-imposition-quebec/",
  "/quebec-paycheck-calculator/",
  "/quebec-tax-brackets/",
  "/quebec-tax-rate/",
  "/calcul-taxes-canada/",
  "/canada-sales-tax-calculator/",
  "/calcul-taxes-ontario/",
  "/ontario-sales-tax-calculator/",
  "/gst-calculator/",
  "/hst-calculator/",
  "/gst-pst-calculator/",
  "/methode-rapide-tps-tvq/",
  "/calcul-pourboire-quebec/",
  "/assets/css/styles.css",
  "/assets/js/calculator.js",
  "/assets/js/salary.js",
  "/assets/js/welcome.js",
  "/assets/js/canada.js",
  "/assets/js/rapide.js",
  "/assets/js/pourboire.js",
  "/assets/js/dates.js",
  "/assets/js/ferie.js",
  "/manifest.webmanifest",
  "/favicon.svg",
  "/icons/icon-192.png",
  "/icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: network-first, fall back to cache (offline)
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("/")))
    );
    return;
  }

  // Static assets: cache-first
  event.respondWith(
    caches.match(req).then((cached) =>
      cached ||
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      })
    )
  );
});
