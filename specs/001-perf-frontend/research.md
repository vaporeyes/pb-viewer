# Research: High-Performance Image Viewer Frontend

**Date**: 2026-03-04

## R1: Web Worker for Base64 Decoding

**Decision**: Use a dedicated Web Worker that receives batch API
responses (JSON with base64 thumbnails), decodes them into Blobs
via `atob` + `Uint8Array`, and transfers object URLs back to the
main thread.

**Rationale**: The current `BatchImageRequester.flush()` decodes
base64 on the main thread inside the `.then()` callback. For a
20-image batch at ~15KB each, `atob` + string concatenation into
a data URL blocks the main thread for 5-15ms, enough to drop a
frame during scroll. Moving this to a Worker isolates the cost.

**Alternatives considered**:
- `createImageBitmap` in Worker: Would be ideal but requires the
  raw image bytes, not base64 strings. Adding a decode step in
  the Worker and transferring the ImageBitmap is more complex and
  only benefits canvas-based rendering (we use `<img>` tags).
- `OffscreenCanvas`: Overkill for thumbnail decode; adds API
  surface without proportional benefit.

## R2: Mathematical Virtual Scroller

**Decision**: Compute all cell positions arithmetically from
`(index, columnsPerRow, cellSize, gap)`. No DOM measurement for
layout. Only measure the viewport dimensions on resize via
`ResizeObserver`.

**Rationale**: The existing `VirtualScroller` already computes
positions mathematically (`row * (itemSize + gap)`) but
recreates all DOM nodes on every scroll update (`innerHTML = ''`
followed by full rebuild). The rewrite keeps the math, adds a
recycling pool, and eliminates `innerHTML` clears.

**Alternatives considered**:
- CSS Grid with `display: contents`: Browser still lays out all
  children even if off-screen. Fails the <200 node constraint.
- `content-visibility: auto`: Promising but inconsistent
  cross-browser and does not guarantee node count limits.

## R3: OpenSeadragon Viewer Component

**Decision**: Extract the viewer into a standalone module
(`viewer.js`) that owns the OpenSeadragon instance lifecycle,
keyboard navigation (J/K/Arrow keys), and `history.pushState`
for deep-linking to individual images.

**Rationale**: The current `openViewer`/`closeViewer` methods are
tightly coupled to `OptimizedImageArchive`. Extracting them lets
the viewer manage its own state and makes keyboard handling
testable in isolation.

**Alternatives considered**:
- Leaflet.js: Designed for maps, not images. Tile source
  integration is more complex.
- Custom canvas renderer: Unnecessary when OpenSeadragon already
  handles tile-based zoom with hardware acceleration.

## R4: IndexedDB-Backed Service Worker Cache

**Decision**: Implement `sw.js` with a Stale-While-Revalidate
strategy. Thumbnails (matched by `/api/thumbnail/{id}`) are
stored in IndexedDB as Blobs keyed by the 32-char image ID.
Full-res images are NOT cached.

**Rationale**: Cache API has a 50MB soft limit on some browsers
and no built-in LRU eviction. IndexedDB gives explicit control
over eviction (LRU by access timestamp) and can store binary
Blobs efficiently. The 32-char ID from the Go backend is a
stable, unique key.

**Alternatives considered**:
- Cache API only: Simpler but lacks eviction control. Risk of
  unbounded growth.
- localStorage: 5MB limit, string-only. Not viable for images.

## R5: GPU Paint Optimization

**Decision**: Apply `contain: strict` and
`will-change: transform` to `.image-tile` elements. Use
`transform: translate3d(x, y, 0)` instead of `top`/`left` for
cell positioning.

**Rationale**: The existing code uses `position: absolute` with
`top`/`left` which triggers layout recalculation. `translate3d`
promotes each tile to its own compositor layer, avoiding reflow
during scroll.

**Alternatives considered**:
- `will-change: auto`: No effect; the browser already decides.
- Blanket `will-change` on all elements: Creates excessive
  compositor layers, increasing GPU memory. Must be surgical.
