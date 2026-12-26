// Garde l'appli sur le téléphone : elle s'ouvre même sans réseau. En ligne, la dernière version passe d'abord.
const CACHE = "mon-bus-2", FICHIERS = ["./", "index.html", "moteur.js", "dessins.js", "themes.css", "horaires.json", "manifest.json", "icon-180.png", "icon-512.png",
  "polices/bagel-fat-one-latin-400-normal.woff2", "polices/nunito-latin-700-normal.woff2", "polices/nunito-latin-800-normal.woff2", "polices/nunito-latin-900-normal.woff2"]; // changer le numéro à chaque mise à jour
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FICHIERS.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((l) => Promise.all(l.filter((k) => k.startsWith("mon-bus-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), garde = await cache.match(e.request, { ignoreSearch: true });
    const reseau = fetch(e.request).then((r) => { if (r.ok) cache.put(e.request.url.split("?")[0], r.clone()); return r; });
    if (!garde) return reseau;
    reseau.catch(() => {});
    return Promise.race([reseau, new Promise((ok) => setTimeout(() => ok(garde), 2500))]).catch(() => garde);
  })());
});
