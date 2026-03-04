const DB_NAME = 'pb-viewer-cache';
const STORE_NAME = 'thumbnail-cache';
const MAX_ENTRIES = 2000;
const EVICT_COUNT = 500;
const THUMBNAIL_RE = /\/api\/thumbnail\/[0-9a-f]{32}$/;

// --- IndexedDB helpers ---

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('accessedAt', 'accessedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getCached(id) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  }));
}

function putCached(id, blob, etag) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).put({
      id,
      blob,
      etag: etag || null,
      accessedAt: Date.now()
    });
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  }));
}

function evictOldest() {
  return openDB().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const countReq = store.count();
    countReq.onsuccess = () => {
      if (countReq.result <= MAX_ENTRIES) { resolve(); return; }
      const toDelete = countReq.result - MAX_ENTRIES + EVICT_COUNT;
      const idx = store.index('accessedAt');
      const cursorReq = idx.openCursor();
      let deleted = 0;
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || deleted >= toDelete) { resolve(); return; }
        store.delete(cursor.primaryKey);
        deleted++;
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    };
    countReq.onerror = () => reject(countReq.error);
  }));
}

// --- Service Worker lifecycle ---

self.addEventListener('install', () => { self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// --- Fetch: stale-while-revalidate for thumbnails ---

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !THUMBNAIL_RE.test(new URL(request.url).pathname)) {
    return; // pass through to network
  }

  const id = new URL(request.url).pathname.split('/').pop();

  event.respondWith(
    getCached(id).then(cached => {
      if (cached) {
        // Return cached immediately, revalidate in background
        event.waitUntil(revalidate(request, id, cached.etag));
        return new Response(cached.blob, {
          headers: { 'Content-Type': cached.blob.type || 'image/jpeg' }
        });
      }
      // Not cached: fetch, store, return
      return fetch(request).then(response => {
        if (response.ok) {
          const etag = response.headers.get('ETag');
          const cloned = response.clone();
          event.waitUntil(
            cloned.blob()
              .then(blob => putCached(id, blob, etag))
              .then(() => evictOldest())
          );
        }
        return response;
      });
    }).catch(() => fetch(request))
  );
});

function revalidate(request, id, cachedEtag) {
  return fetch(request).then(response => {
    if (!response.ok) return;
    const networkEtag = response.headers.get('ETag');
    if (cachedEtag && networkEtag && cachedEtag === networkEtag) return;
    return response.blob()
      .then(blob => putCached(id, blob, networkEtag))
      .then(() => evictOldest());
  }).catch(() => {}); // background revalidation failures are silent
}

// --- Message handler ---

self.addEventListener('message', (event) => {
  const { action } = event.data || {};
  const port = event.ports[0];

  if (action === 'clearCache') {
    openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    }))
    .then(() => port && port.postMessage({ cleared: true }))
    .catch(() => port && port.postMessage({ cleared: false }));
  }

  if (action === 'getCacheSize') {
    openDB().then(db => new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const count = countReq.result;
        // Estimate size by iterating blobs
        const cursorReq = store.openCursor();
        let totalBytes = 0;
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (!cursor) {
            resolve({ size: totalBytes, count });
            return;
          }
          if (cursor.value.blob && cursor.value.blob.size) {
            totalBytes += cursor.value.blob.size;
          }
          cursor.continue();
        };
        cursorReq.onerror = () => reject(cursorReq.error);
      };
      countReq.onerror = () => reject(countReq.error);
    }))
    .then(result => port && port.postMessage(result))
    .catch(() => port && port.postMessage({ size: 0, count: 0 }));
  }
});
