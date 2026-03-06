# Research: Performance Image Viewer Frontend

**Branch**: `003-perf-frontend` | **Date**: 2026-03-05

## R1: Virtual Scrolling Strategy

**Decision**: Mathematical coordinate-based positioning with DOM recycling pool.

**Rationale**: The grid has a uniform cell size at any given zoom level, making position calculation trivial: `row = floor(index / columns)`, `col = index % columns`, `y = row * cellSize`, `x = col * cellSize`. No DOM measurement is needed. A recycling pool of ~200 tile elements avoids createElement/removeChild churn.

**Alternatives considered**:
- CSS Grid with `display: contents` -- still creates all DOM nodes, fails at 100k+ items
- `content-visibility: auto` -- browser-native virtualization but inconsistent cross-browser support and no control over recycling
- Third-party virtual scroll libraries (react-virtualized, etc.) -- adds framework dependency; this project uses vanilla JS

## R2: Base64 Decode Pipeline

**Decision**: Dedicated Web Worker for base64-to-Blob conversion. Main thread posts base64 strings, Worker returns Blob via `transferable` or objectURL string.

**Rationale**: A single 200x200 JPEG thumbnail is ~10-20KB base64. Decoding 50 thumbnails in a batch response means ~500KB-1MB of string processing. `atob()` + `Uint8Array` construction + `new Blob()` takes 2-5ms per image -- at 50 images, that's 100-250ms blocking the main thread if done synchronously.

**Alternatives considered**:
- Decode on main thread with chunked scheduling via `setTimeout` -- still blocks for each chunk, complex to manage
- `fetch()` with data: URLs -- browser decodes internally but creates garbage and is slower than direct `atob`
- Request raw binary from server instead of base64 -- would require backend API change; batch endpoint currently returns JSON with base64 strings

## R3: Request Priority (LIFO Queue)

**Decision**: LIFO stack for pending thumbnail requests. When the user scrolls, new visible tile IDs are pushed to the top. Stale requests (tiles no longer visible) are dropped before being sent.

**Rationale**: During fast scroll, the user sees only the final resting position. Fetching thumbnails for intermediate positions wastes bandwidth and delays the images the user actually wants to see. LIFO ensures the most recently visible tiles get network priority.

**Alternatives considered**:
- FIFO queue (standard) -- loads oldest requests first, user sees blank tiles at current position while old tiles load offscreen
- AbortController on every request -- overhead of creating/aborting many controllers; batch API makes per-image abort impractical
- Debounce scroll before loading -- adds latency to all scroll stops, not just fast scroll

## R4: Service Worker Cache Strategy

**Decision**: IndexedDB-backed Service Worker with stale-while-revalidate for thumbnail requests. Cache key is the image ID. LRU eviction when cache exceeds a configurable size limit.

**Rationale**: The Cache API has poor support for programmatic eviction and size queries. IndexedDB allows storing blobs with metadata (timestamp, access count) and running eviction queries. Stale-while-revalidate shows cached content instantly and updates in the background, balancing freshness with perceived speed.

**Alternatives considered**:
- Cache API only -- no size management, no metadata, limited eviction control
- localStorage -- 5MB limit, string-only, unsuitable for binary data
- No caching (rely on HTTP cache headers) -- server already sets `Cache-Control: public, max-age=86400`, but HTTP cache cannot serve stale content while revalidating and has no cross-session persistence guarantee

## R5: Grid Zoom Implementation

**Decision**: Single CSS custom property `--tile-size` on the grid container. The VirtualScroller reads this value to compute positions. A non-linear mapping (quadratic curve) maps slider position (0-1) to tile size (50px-500px), giving finer control at smaller sizes.

**Rationale**: Updating one CSS variable is a single style recalculation. The VirtualScroller then recomputes column count and all visible tile positions in a single rAF pass. No per-tile style writes needed.

**Alternatives considered**:
- Per-tile inline styles -- O(n) style writes where n = visible tiles, triggers style recalc cascade
- CSS `zoom` property -- non-standard, inconsistent behavior, affects layout in unpredictable ways
- CSS `scale()` transform -- scales content including text/borders, creates blurry rendering at non-integer scales

## R6: Deep-Zoom Viewer

**Decision**: OpenSeadragon loaded from CDN (cdnjs or unpkg). For single-resolution images (not tiled), use OpenSeadragon's `type: 'image'` tile source which treats a single image URL as a simple zoomable image.

**Rationale**: OpenSeadragon is the de facto standard for browser-based deep-zoom. It handles touch gestures, mouse wheel zoom, keyboard navigation, and tiled image pyramids. Writing a custom pan/zoom viewer is complex and error-prone (inertia, boundary clamping, touch normalization).

**Alternatives considered**:
- Leaflet -- designed for maps, adds geographic abstractions unnecessary for images
- Custom canvas-based viewer -- significant development effort for pan/zoom/touch/keyboard
- CSS `overflow: scroll` with `transform: scale()` -- poor zoom UX, no inertia, no keyboard support

## R7: Technology Choices

**Decision**: Vanilla JavaScript (ES modules), no build step, no framework.

**Rationale**: The frontend is a single-page viewer with ~6 modules. A framework adds download weight, build complexity, and abstraction layers that interfere with the low-level DOM recycling and GPU compositing optimizations required by the constitution. ES modules are natively supported in all target browsers.

**Alternatives considered**:
- React/Vue/Svelte -- adds 30-100KB+ gzipped, requires build tooling, virtual DOM conflicts with manual DOM recycling strategy
- Lit/Web Components -- lighter but still adds abstraction over the DOM recycling pattern
- TypeScript -- adds type safety but requires a build step; acceptable future addition behind a build flag

## R8: Backend API Contract

**Decision**: Use the existing Go backend API as-is. No backend changes required.

**Rationale**: The backend already provides all needed endpoints:
- `GET /api/images?page=N&per_page=N&sort=S&order=O&search=Q` -- paginated image list
- `POST /api/thumbnails/batch` with `{"ids": [...]}` -- batch thumbnail fetch (max 50), returns `{"thumbnails": {"id": "base64..."}, "errors": {"id": "msg"}}`
- `GET /api/thumbnail/{id}` -- single thumbnail (binary JPEG with ETag/Cache-Control)
- `GET /api/scan` -- trigger rescan

The batch endpoint returns base64 in JSON which aligns with the Worker decode pipeline. The single thumbnail endpoint returns binary JPEG with proper cache headers, suitable for Service Worker caching and for the full-resolution viewer.
