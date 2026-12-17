// 品物・顔の画像をこの端末に残しておく（GitHub Pages は10分しか残さず、サイトを更新するたびに全部読み直させるため）。
// 画像の URL には ?v=版 が付いているので、版が同じあいだは取りに行かない。版が変わった画像だけ読み直し、古い版は消す。
// 画像以外（HTML・JS・CSS）には手を出さない。
const CACHE = "mabimo-img-v1";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (!/\/(items|faces)\/[^/]+\.webp$/.test(url.pathname) || !url.searchParams.has("v")) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(e.request);
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok) {
      await cache.put(e.request, res.clone());
      // 同じ画像の古い版を消す
      for (const k of await cache.keys()) {
        const u = new URL(k.url);
        if (u.pathname === url.pathname && u.search !== url.search) cache.delete(k);
      }
    }
    return res;
  })());
});
