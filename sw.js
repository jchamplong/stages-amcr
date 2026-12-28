importScripts('./versions.js');
const CACHE = 'stages-amcr-shell-' + globalThis.AMCR_RELEASES[0].version;
const HOME = new URL('./index.html', self.location).href;
const ASSETS = ['./index.html', './versions.js', './config.js', './auth.js', './admin.js', './watch.js', './student.js', './pilot-data.json', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('stages-amcr-shell-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode !== 'navigate' && !ASSETS.some(asset => new URL(asset,self.location).href === request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = request.mode === 'navigate' ? HOME : request;
    try {
      const response = await fetch(request, {cache:'no-cache'});
      if (!response.ok) throw new Error('Fichier indisponible');
      await cache.put(key,response.clone());
      return response;
    } catch {
      return (await cache.match(key)) || Response.error();
    }
  })());
});

self.addEventListener('message',event=>{
  if(event.data?.type==='AMCR_GET_VERSION')event.source?.postMessage({type:'AMCR_VERSION',release:globalThis.AMCR_RELEASES[0]});
});
