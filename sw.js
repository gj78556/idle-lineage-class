const CACHE_CONTROL_VERSION = '20260718-cn-fast-1';
const APP_CACHE = 'idle-lineage-app-' + CACHE_CONTROL_VERSION;
const RUNTIME_CACHE = 'idle-lineage-runtime-' + CACHE_CONTROL_VERSION;
const APP_SHELL = ['./', './index.html'];
const CACHE_FIRST_DESTINATIONS = new Set(['image', 'audio', 'font', 'video']);
const FAST_UPDATE_DESTINATIONS = new Set(['script', 'style', 'worker']);

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(APP_CACHE)
            .then(cache => cache.addAll(APP_SHELL))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys
                .filter(key => key.indexOf('idle-lineage-') === 0 && key !== APP_CACHE && key !== RUNTIME_CACHE)
                .map(key => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

function sameOrigin(req) {
    try { return new URL(req.url).origin === self.location.origin; }
    catch (e) { return false; }
}

function cacheFirst(req) {
    return caches.open(RUNTIME_CACHE).then(cache => (
        cache.match(req).then(hit => {
            if (hit) {
                fetch(req).then(resp => {
                    if (resp && resp.ok) cache.put(req, resp.clone());
                }).catch(() => {});
                return hit;
            }
            return fetch(req).then(resp => {
                if (resp && resp.ok) cache.put(req, resp.clone());
                return resp;
            });
        })
    ));
}

function staleWhileRevalidate(req) {
    return caches.open(RUNTIME_CACHE).then(cache => (
        cache.match(req).then(hit => {
            const fresh = fetch(req).then(resp => {
                if (resp && resp.ok) cache.put(req, resp.clone());
                return resp;
            });
            return hit || fresh;
        })
    ));
}

function documentNetworkFirst(req) {
    return caches.open(APP_CACHE).then(cache => (
        fetch(req, { cache: 'no-store' }).then(resp => {
            if (resp && resp.ok) cache.put(req, resp.clone());
            return resp;
        }).catch(() => cache.match(req).then(hit => hit || cache.match('./index.html')))
    ));
}

self.addEventListener('fetch', event => {
    const req = event.request;
    if (req.method !== 'GET' || !sameOrigin(req)) return;

    const url = new URL(req.url);
    if (req.mode === 'navigate' || req.destination === 'document' || url.pathname.endsWith('.html')) {
        event.respondWith(documentNetworkFirst(req));
        return;
    }

    if (CACHE_FIRST_DESTINATIONS.has(req.destination) || /\/(assets|public\/assets)\//.test(url.pathname)) {
        event.respondWith(cacheFirst(req));
        return;
    }

    if (FAST_UPDATE_DESTINATIONS.has(req.destination) || url.pathname.endsWith('.js') || url.pathname.endsWith('.css') || url.pathname.endsWith('.json')) {
        event.respondWith(staleWhileRevalidate(req));
    }
});
