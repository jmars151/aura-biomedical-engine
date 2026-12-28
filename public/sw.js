const CACHE_PREFIX = 'aura-shell-';
const CACHE_NAME = 'aura-shell-v2';
const CORE_SHELL_URLS = ['/', '/index.html', '/favicon.svg', '/icons.svg', '/offline.html'];
const PRECACHE_ASSETS = /*__PRECACHE_MANIFEST__*/[];

const INLINE_OFFLINE_HTML =
  '<!doctype html><html lang="en"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>AURA Biomedical - Offline</title></head><body style="margin:0;font-family:system-ui,-apple-system,sans-serif;background:#0a0a0c;color:#f8fafc;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px;"><main style="max-width:440px;padding:32px;border-radius:16px;background:rgba(22,22,26,0.9);border:1px solid rgba(255,255,255,0.12);"><h1 style="margin:0 0 10px 0;font-size:22px;">AURA Biomedical is Offline</h1><p style="margin:0 0 24px 0;font-size:14px;line-height:1.5;color:#94a3b8;">We could not reach the network and the offline app shell is not ready yet. Reconnect and tap Retry.</p><button type="button" onclick="window.location.reload()" style="min-height:44px;padding:12px 24px;border-radius:10px;border:none;background:#8b5cf6;color:#fff;font-size:14px;font-weight:600;cursor:pointer;">Retry</button></main></body></html>';

/**
 * Create a clean Response copy with decoded body bytes and without
 * Content-Encoding, Content-Length, or Transfer-Encoding headers.
 * Prevents browsers from attempting to gunzip an already-decoded cached body.
 */
async function sanitizeResponseForCache(response) {
  const body = await response.arrayBuffer();
  const headers = new Headers(response.headers);
  headers.delete('content-encoding');
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function fetchAndCacheClean(cache, url) {
  try {
    const parsed = new URL(url, self.location.origin);
    if (parsed.origin !== self.location.origin || parsed.pathname.startsWith('/api/')) {
      return false;
    }
    const response = await fetch(new Request(parsed.pathname + parsed.search, { cache: 'no-cache' }));
    if (!response || !response.ok) return false;
    const clean = await sanitizeResponseForCache(response);
    await cache.put(parsed.pathname + parsed.search, clean);
    return true;
  } catch {
    return false;
  }
}

async function matchCleanFromCache(cache, requestOrUrl, fallbackPath = null) {
  const cached =
    (await cache.match(requestOrUrl)) ||
    (fallbackPath ? await cache.match(fallbackPath) : null);
  if (!cached) return null;
  if (
    cached.headers.has('content-encoding') ||
    cached.headers.has('content-length') ||
    cached.headers.has('transfer-encoding')
  ) {
    return sanitizeResponseForCache(cached);
  }
  return cached;
}

async function canBootCachedShell(cache, shellResponse) {
  try {
    const html = await shellResponse.clone().text();
    const scriptMatches = Array.from(
      html.matchAll(/<script[^>]+src=["'](\/assets\/[^"']+)["']/gi)
    );
    if (scriptMatches.length === 0) return true;
    for (const match of scriptMatches) {
      const assetPath = match[1];
      const found = await cache.match(assetPath);
      if (!found) return false;
    }
    return true;
  } catch {
    return false;
  }
}

self.addEventListener('install', (event) => {
  const urlsToPrecache = Array.from(new Set([...CORE_SHELL_URLS, ...PRECACHE_ASSETS]));
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.all(urlsToPrecache.map((u) => fetchAndCacheClean(cache, u))))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'CACHE_APP_SHELL' && Array.isArray(data.urls)) {
    const safeUrls = Array.from(
      new Set(
        data.urls
          .map((u) => {
            try {
              const parsed = new URL(u, self.location.origin);
              if (parsed.origin !== self.location.origin || parsed.pathname.startsWith('/api/')) {
                return null;
              }
              return parsed.pathname + parsed.search;
            } catch {
              return null;
            }
          })
          .filter(Boolean)
      )
    );
    if (safeUrls.length > 0) {
      event.waitUntil(
        caches
          .open(CACHE_NAME)
          .then((cache) => Promise.all(safeUrls.map((u) => fetchAndCacheClean(cache, u))))
      );
    }
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/sw.js') return;

  const cacheKey = url.pathname + url.search;

  // Navigation requests: network-first, storing cleaned shell copies, falling back to cached shell or offline page
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            event.waitUntil(
              Promise.all([caches.open(CACHE_NAME), sanitizeResponseForCache(copy)])
                .then(([cache, clean]) =>
                  Promise.all([
                    cache.put('/index.html', clean.clone()),
                    cache.put('/', clean),
                  ])
                )
                .catch(() => {})
            );
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cachedShell =
            (await matchCleanFromCache(cache, '/index.html')) ||
            (await matchCleanFromCache(cache, '/'));
          if (cachedShell && (await canBootCachedShell(cache, cachedShell))) {
            return cachedShell;
          }
          const offlineFallback = await matchCleanFromCache(cache, '/offline.html');
          if (offlineFallback) return offlineFallback;
          return new Response(INLINE_OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  // Hashed Vite assets (JS, lazy chunks, CSS, fonts): cache-first with clean copies
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await matchCleanFromCache(cache, request, cacheKey);
        if (cached) return cached;
        try {
          const response = await fetch(request);
          if (response && response.ok) {
            const copy = response.clone();
            event.waitUntil(
              sanitizeResponseForCache(copy)
                .then((clean) => cache.put(cacheKey, clean))
                .catch(() => {})
            );
          }
          return response;
        } catch {
          return new Response('', { status: 503, statusText: 'Offline' });
        }
      })
    );
    return;
  }

  // Other same-origin static files (SVGs, icons, fonts, manifest): network-first with clean cache fallback
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          event.waitUntil(
            Promise.all([caches.open(CACHE_NAME), sanitizeResponseForCache(copy)])
              .then(([cache, clean]) => cache.put(cacheKey, clean))
              .catch(() => {})
          );
        }
        return response;
      })
      .catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached = await matchCleanFromCache(cache, request, cacheKey);
        if (cached) return cached;
        return new Response('', { status: 503, statusText: 'Offline' });
      })
  );
});
