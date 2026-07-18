const CACHE_CONTROL_VERSION = '20260718-no-store-1';
const NETWORK_FIRST_DESTINATIONS = new Set(['document', 'script', 'style', 'worker']);

self.addEventListener('install', event => {
    event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);
    if (url.origin !== self.location.origin) return;

    const shouldBypassCache =
        NETWORK_FIRST_DESTINATIONS.has(req.destination) ||
        url.pathname.endsWith('.html') ||
        url.pathname.endsWith('.js') ||
        url.pathname.endsWith('.css') ||
        url.pathname.endsWith('.json');

    if (!shouldBypassCache) return;

    event.respondWith(fetch(new Request(req, { cache: 'no-store' })));
});
