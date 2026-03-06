// ImageLoader: LIFO priority queue for thumbnail loading with off-thread decode.
// Batches image IDs, fetches from /api/thumbnails/batch, dispatches to decode Worker.

export class ImageLoader {
  constructor() {
    this._stack = [];
    this._pending = false;
    this._callbacks = new Map();
    this._objectUrls = new Map();
    this._worker = new Worker('decode-worker.js');
    this._worker.onmessage = (e) => this._onWorkerMessage(e);
    this._paused = false;
    this._abortController = null;

    // Pause fetching when tab is hidden.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
      else this.resume();
    });
  }

  // Register a callback for when a specific image ID is decoded.
  onDecoded(id, callback) {
    this._callbacks.set(id, callback);
  }

  // Remove callback for an image ID.
  removeCallback(id) {
    this._callbacks.delete(id);
  }

  // Push IDs onto the LIFO stack and schedule a flush.
  // If an ID is already decoded, fire the callback immediately.
  requestBatch(ids) {
    for (const id of ids) {
      const url = this._objectUrls.get(id);
      if (url) {
        const cb = this._callbacks.get(id);
        if (cb) cb(url, null);
        continue;
      }
      this._stack.push(id);
    }
    this._scheduleFlush();
  }

  // Cancel pending fetches and clear the request stack.
  cancelPending() {
    this._stack.length = 0;
    if (this._abortController) {
      this._abortController.abort();
      this._abortController = null;
    }
  }

  // Revoke all tracked objectURLs and clear state.
  cleanup() {
    this.cancelPending();
    for (const url of this._objectUrls.values()) {
      URL.revokeObjectURL(url);
    }
    this._objectUrls.clear();
    this._callbacks.clear();
  }

  // Revoke a single objectURL by image ID.
  revokeUrl(id) {
    const url = this._objectUrls.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      this._objectUrls.delete(id);
    }
  }

  _scheduleFlush() {
    if (this._pending || this._paused) return;
    this._pending = true;
    // Use microtask to batch multiple requestBatch calls in the same frame.
    queueMicrotask(() => {
      this._pending = false;
      this._flush();
    });
  }

  async _flush() {
    if (this._stack.length === 0 || this._paused) return;

    // Pop up to 50 IDs from the top of the stack (LIFO).
    const ids = [];
    const seen = new Set();
    while (ids.length < 50 && this._stack.length > 0) {
      const id = this._stack.pop();
      // Deduplicate within the batch and skip already-loaded images.
      if (!seen.has(id) && !this._objectUrls.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }

    if (ids.length === 0) return;

    try {
      if (!this._abortController) {
        this._abortController = new AbortController();
      }
      const resp = await fetch('/api/thumbnails/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
        signal: this._abortController.signal,
      });

      if (!resp.ok) return;
      const data = await resp.json();

      // Only decode thumbnails that still have an active callback (tile not recycled).
      const batch = [];
      for (const [id, base64] of Object.entries(data.thumbnails || {})) {
        if (this._callbacks.has(id) && !this._objectUrls.has(id)) {
          batch.push({ id, base64 });
        }
      }
      if (batch.length > 0) {
        this._worker.postMessage(batch);
      }

      // Notify callbacks about errors.
      for (const [id, msg] of Object.entries(data.errors || {})) {
        const cb = this._callbacks.get(id);
        if (cb) cb(null, msg);
      }
    } catch (err) {
      // Network or abort error; silently drop this batch.
    }

    // If there are more items in the stack, schedule another flush.
    if (this._stack.length > 0) {
      this._scheduleFlush();
    }
  }

  _onWorkerMessage(e) {
    const { id, objectUrl, error } = e.data;
    if (error) {
      const cb = this._callbacks.get(id);
      if (cb) cb(null, error);
      return;
    }
    this._objectUrls.set(id, objectUrl);
    const cb = this._callbacks.get(id);
    if (cb) cb(objectUrl, null);
  }

  // Pause/resume for visibility-aware fetching (added in T023).
  pause() { this._paused = true; }
  resume() {
    this._paused = false;
    if (this._stack.length > 0) this._scheduleFlush();
  }
}
