# Quickstart: Frontend Development

## Prerequisites

- Go backend running (`go run ./cmd/server` from repo root)
- Modern browser (Chrome 90+, Firefox 90+, Safari 15+)
- No build toolchain required (vanilla JS, no bundler)

## File Layout

```
frontend/
  src/
    app.js           # Main application (OptimizedImageArchive)
    virtual-scroller.js  # VirtualScroller with DOM recycling
    image-loader.js  # OptimizedImageLoader + Worker management
    viewer.js        # OpenSeadragon viewer component
    decode-worker.js # Web Worker for base64 decode
    sw.js            # Service Worker (thumbnail caching)
    styles.css       # Styles with GPU-optimized tile classes
    index.html       # Entry point
```

## Development Workflow

1. Start the Go backend:
   ```bash
   cd /path/to/pb-viewer
   go run ./cmd/server --dir /path/to/images
   ```

2. Open `http://localhost:8000` in browser.

3. Edit files in `frontend/src/` -- the Go server serves
   static files from the configured static directory.

4. Hard-refresh (Cmd+Shift+R) to bypass Service Worker cache
   during development.

## Verifying Performance

1. Open Chrome DevTools > Performance panel
2. Record a 5-second scroll interaction
3. Check:
   - No frames > 16ms in the flame chart
   - DOM node count < 200 (Elements panel)
   - No long tasks on main thread during scroll

## Service Worker Development

To test SW changes:
1. DevTools > Application > Service Workers
2. Check "Update on reload"
3. Refresh the page

To clear cached thumbnails:
```js
window.cacheManager.clearCache()
```
