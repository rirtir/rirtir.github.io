// ドリーズーム撮影ガイド：古い版が残らないようにする Service Worker。
// GitHub Pages は index.html などを 10 分キャッシュしてよいと返すため、ページ・スクリプトは毎回サーバーに確かめてから使う（変わっていなければ 304 で軽い）。
// オフライン用の保存はしない。通信できないときだけブラウザのキャッシュを使う。
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(fetch(req, { cache: 'no-cache' }).catch(() => fetch(req)));
});
