// Service Worker: IndexedDB-backed stale-while-revalidate cache for thumbnails.
// Intercepts GET /api/thumbnail/* requests.
// LRU eviction when cache exceeds MAX_ENTRIES.

const DB_NAME = 'thumb-cache';
const STORE_NAME = 'thumbnails';
const DB_VERSION = 1;
const MAX_ENTRIES = 5000;

// --- IndexedDB helpers ---

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('accessedAt', 'accessedAt');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function getEntry(db, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

function putEntry(db, entry) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function countEntries(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function evictOldest(db, count) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('accessedAt');
    const req = index.openCursor();
    let deleted = 0;
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor || deleted >= count) {
        resolve(deleted);
        return;
      }
      cursor.delete();
      deleted++;
      cursor.continue();
    };
    req.onerror = () => reject(req.error);
  });
}

// --- Service Worker lifecycle ---

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// --- Fetch interception ---

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only intercept single thumbnail requests.
  if (event.request.method !== 'GET') return;
  const match = url.pathname.match(/^\/api\/thumbnail\/([a-f0-9]{32})$/);
  if (!match) return;

  const imageId = match[1];
  event.respondWith(handleThumbnailRequest(event.request, imageId));
});

async function handleThumbnailRequest(request, imageId) {
  let db;
  try {
    db = await openDB();
  } catch {
    // IndexedDB unavailable; fall through to network.
    return fetch(request);
  }

  const cached = await getEntry(db, imageId);

  if (cached) {
    // Update access time (fire and forget).
    putEntry(db, { ...cached, accessedAt: Date.now() }).catch(() => {});

    // Revalidate in background.
    revalidate(db, request, imageId);

    return new Response(cached.blob, {
      headers: { 'Content-Type': 'image/jpeg' },
    });
  }

  // No cache -- fetch from network.
  try {
    const resp = await fetch(request);
    if (resp.ok) {
      const blob = await resp.clone().blob();
      const now = Date.now();
      await putEntry(db, { id: imageId, blob, cachedAt: now, accessedAt: now });
      runEviction(db);
    }
    return resp;
  } catch (err) {
    return new Response('Service unavailable', { status: 503 });
  }
}

async function revalidate(db, request, imageId) {
  try {
    const resp = await fetch(request);
    if (resp.ok) {
      const blob = await resp.blob();
      const now = Date.now();
      await putEntry(db, { id: imageId, blob, cachedAt: now, accessedAt: now });
    }
  } catch {
    // Revalidation failed silently.
  }
}

async function runEviction(db) {
  try {
    const count = await countEntries(db);
    if (count > MAX_ENTRIES) {
      const excess = count - MAX_ENTRIES + Math.floor(MAX_ENTRIES * 0.1);
      await evictOldest(db, excess);
    }
  } catch {
    // Eviction failed silently.
  }
}
