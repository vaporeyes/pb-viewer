// ImageLoader: priority queue + batch requester + Web Worker decode.
// Public API: loadImage(url, priority, isThumbnail) -> Promise<string (objectURL)>

export class ImageLoader {
    constructor() {
        this.cache = new Map();       // url -> objectURL
        this.queue = [];              // { url, imageId, priority, resolve, reject }
        this.activeLoads = 0;
        this.maxConcurrent = 6;

        // Batch requester state
        this.pendingBatch = [];       // { imageId, size, resolve, reject }
        this.batchTimer = null;
        this.batchSize = 20;
        this.batchDelay = 50;

        // Worker
        this.worker = new Worker('decode-worker.js');
        this.pendingDecodes = new Map(); // requestId -> { resolvers }
        this.nextRequestId = 0;
        this.worker.addEventListener('message', (e) => this._onWorkerMessage(e));
    }

    loadImage(url, priority = 0, isThumbnail = false) {
        if (this.cache.has(url)) {
            return Promise.resolve(this.cache.get(url));
        }

        // Thumbnails go through batch path
        if (isThumbnail) {
            const match = url.match(/\/api\/thumbnail\/([0-9a-f]{32})/);
            if (match) {
                return this._requestBatchThumbnail(match[1], url);
            }
        }

        return new Promise((resolve, reject) => {
            // LIFO: push to front for high-priority (viewport) items
            if (priority > 5) {
                this.queue.unshift({ url, priority, resolve, reject });
            } else {
                this.queue.push({ url, priority, resolve, reject });
            }
            this._processQueue();
        });
    }

    clearCache() {
        for (const objectUrl of this.cache.values()) {
            if (objectUrl.startsWith('blob:')) {
                URL.revokeObjectURL(objectUrl);
            }
        }
        this.cache.clear();
    }

    // -- Batch thumbnail loading --

    _requestBatchThumbnail(imageId, originalUrl) {
        const cacheKey = originalUrl;
        if (this.cache.has(cacheKey)) {
            return Promise.resolve(this.cache.get(cacheKey));
        }

        return new Promise((resolve, reject) => {
            this.pendingBatch.push({ imageId, originalUrl, resolve, reject });

            if (this.pendingBatch.length >= this.batchSize) {
                this._flushBatch();
            } else {
                this._scheduleBatchFlush();
            }
        });
    }

    _scheduleBatchFlush() {
        if (this.batchTimer) return;
        this.batchTimer = setTimeout(() => this._flushBatch(), this.batchDelay);
    }

    async _flushBatch() {
        if (this.pendingBatch.length === 0) return;

        const batch = this.pendingBatch.splice(0, this.batchSize);
        this.batchTimer = null;

        try {
            const ids = batch.map(r => r.imageId);
            const response = await fetch('/api/thumbnails/batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids }),
            });

            if (!response.ok) throw new Error('Batch request failed');
            const data = await response.json();

            if (data.thumbnails && Object.keys(data.thumbnails).length > 0) {
                // Decode base64 in Worker
                await this._decodeInWorker(data.thumbnails, batch);
            } else {
                // No thumbnails returned; fall back to direct URLs
                this._fallbackBatch(batch);
            }
        } catch {
            this._fallbackBatch(batch);
        }

        if (this.pendingBatch.length > 0) {
            this._scheduleBatchFlush();
        }
    }

    _decodeInWorker(thumbnails, batch) {
        const requestId = String(this.nextRequestId++);
        return new Promise((resolve) => {
            this.pendingDecodes.set(requestId, { batch, resolve });
            this.worker.postMessage({ type: 'decode', requestId, thumbnails });
        });
    }

    _onWorkerMessage(e) {
        const { type, requestId, results } = e.data;
        if (type !== 'decoded') return;

        const pending = this.pendingDecodes.get(requestId);
        if (!pending) return;
        this.pendingDecodes.delete(requestId);

        const { batch, resolve } = pending;

        for (const req of batch) {
            const blob = results[req.imageId];
            if (blob) {
                const objectUrl = URL.createObjectURL(blob);
                this.cache.set(req.originalUrl, objectUrl);
                req.resolve(objectUrl);
            } else {
                // Fallback to direct URL
                this.cache.set(req.originalUrl, req.originalUrl);
                req.resolve(req.originalUrl);
            }
        }

        resolve();
    }

    _fallbackBatch(batch) {
        for (const req of batch) {
            this.cache.set(req.originalUrl, req.originalUrl);
            req.resolve(req.originalUrl);
        }
    }

    // -- Individual image loading via queue --

    _processQueue() {
        while (this.activeLoads < this.maxConcurrent && this.queue.length > 0) {
            const item = this.queue.shift();
            this.activeLoads++;

            const img = new Image();
            img.onload = () => {
                this.activeLoads--;
                this.cache.set(item.url, item.url);
                item.resolve(item.url);
                this._processQueue();
            };
            img.onerror = () => {
                this.activeLoads--;
                item.reject(new Error('Failed to load image'));
                this._processQueue();
            };
            img.src = item.url;
        }
    }
}
