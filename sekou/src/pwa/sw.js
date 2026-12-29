// 電波のない所でも開けるように、画面（index.html）を端末に置いておく。つながるときは、いつも新しい版を取りに行く
//   現場のデータ・写真は、ここでは扱わない（ブラウザの中の IndexedDB にある。同期は、画面の側が Google ドライブと直接やり取りする）
const CACHE = 'sekou-__VER__', PAGE = './', FILES = [PAGE, 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('sekou-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const scope = new URL(self.registration.scope), u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== scope.origin || !u.pathname.startsWith(scope.pathname)) return;
  const rest = u.pathname.slice(scope.pathname.length), key = rest === '' || rest === 'index.html' ? PAGE : FILES.includes(rest) ? rest : null;
  if (!key) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), old = await c.match(key);
    const net = fetch(e.request).then(r => { if (r.ok) e.waitUntil(c.put(key, r.clone())); return r; });
    if (!old) return net;
    // 電波が弱くて返事が来ないとき（5秒）・つながらないとき・サーバーの不調のときは、置いてある画面を出す
    const r = await Promise.race([net.catch(() => null), new Promise(res => setTimeout(res, 5000, null))]);
    return r && r.ok ? r : old;
  })());
});
