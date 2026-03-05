# Quickstart: Performance Image Viewer Frontend

**Branch**: `003-perf-frontend` | **Date**: 2026-03-05

## Prerequisites

- Go 1.22+ (for the backend server)
- A directory of images to serve
- A modern browser (Chrome/Firefox/Safari)

## Running

```bash
# From repo root
go run ./cmd/server --root /path/to/images --static ./frontend/src

# Open browser
open http://localhost:8080
```

The `--static` flag points to the frontend source directory. No build step
is required -- the frontend uses native ES modules.

## Project Structure

```
frontend/src/
  index.html          # Entry point, loads app.js as ES module
  styles.css          # All styles: grid, tiles, viewer, controls
  app.js              # Orchestrator: wires modules together
  virtual-scroller.js # Grid virtualization engine
  image-loader.js     # LIFO queue, batch API, Worker dispatch
  decode-worker.js    # Web Worker: base64 -> Blob -> objectURL
  viewer.js           # OpenSeadragon wrapper, keyboard nav
  url-state.js        # URL <-> state synchronization
  sw.js               # Service Worker: IndexedDB cache, SWR
```

## Development Workflow

1. Edit any `.js` or `.css` file in `frontend/src/`
2. Refresh the browser (no build step)
3. Use Chrome DevTools Performance panel to verify 60fps scroll
4. Use Elements panel to verify DOM node count stays under 200

## Verification Checklist

After implementation, verify these manually:

- [ ] Grid loads and displays thumbnails
- [ ] Scroll at 400px/s for 30s: DevTools shows 55+ fps
- [ ] `document.querySelectorAll('.tile').length` never exceeds 200
- [ ] Click thumbnail -> viewer opens with pan/zoom
- [ ] J/K keys navigate between images in viewer
- [ ] Escape closes viewer, grid scroll position preserved
- [ ] Sort dropdown changes sort order, grid reloads
- [ ] Zoom slider changes tile size from 50px to 500px
- [ ] URL updates when sort/viewer state changes
- [ ] Browser back/forward navigates state
- [ ] Close tab, reopen: cached thumbnails appear instantly
- [ ] Memory panel: no growth trend after 60s scroll session

## Performance Testing

```javascript
// Paste in DevTools console to count tiles
setInterval(() => {
  const tiles = document.querySelectorAll('.tile');
  console.log(`Tiles: ${tiles.length}`);
}, 1000);
```

```javascript
// Check objectURL leak (should stay stable)
let lastCount = 0;
setInterval(() => {
  const imgs = document.querySelectorAll('.tile img');
  const withSrc = [...imgs].filter(i => i.src.startsWith('blob:'));
  if (withSrc.length !== lastCount) {
    console.log(`Active objectURLs: ${withSrc.length}`);
    lastCount = withSrc.length;
  }
}, 2000);
```
