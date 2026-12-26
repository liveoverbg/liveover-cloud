const CACHE_NAME = 'liveover-v51-guild-dock-safe-install';
const CORE_ASSETS = [
  '/',
  '/for-you.css?v=65ad42f54e1a',
  '/app.js?v=294cf99b734e'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/'))) return;
  const offline = () => new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  const assets = url.origin === self.location.origin && ['/app.js','/for-you.css','/for-you/for-you.css'].includes(url.pathname);
  if (assets) {
    event.respondWith(fetch(req,{cache:'no-store'}).then(async res=>{
      if(res.ok)try{const c=await caches.open(CACHE_NAME);await c.put(req,res.clone());}catch{}
      return res;
    }).catch(async()=>{try{return await caches.match(req)||offline();}catch{return offline();}}));
    return;
  }

  const isHtml = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  if (isHtml) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
         .catch(async () => { try { return await caches.match(req) || await caches.match('/') || offline(); } catch { return offline(); } })
    );
    return;
  }

  const networkFetch = fetch(req).then(async res=>{
    if(res.ok)try{const c=await caches.open(CACHE_NAME);await c.put(req,res.clone());}catch{}
    return res;
  }).catch(()=>offline());
  event.waitUntil(networkFetch.then(()=>{}));
  event.respondWith(caches.match(req).catch(()=>null).then(cached=>cached||networkFetch));
});























