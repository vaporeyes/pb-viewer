# Implementation Plan: Performance Image Viewer Frontend

**Branch**: `003-perf-frontend` | **Date**: 2026-03-05 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `/specs/003-perf-frontend/spec.md`

## Summary

Build a zero-jank image viewer frontend using vanilla ES modules with virtual scrolling, off-thread decode, LIFO priority loading, and GPU-composited positioning. The frontend serves 100k+ image libraries at 60fps with under 200 DOM nodes, backed by a Service Worker cache for instant return visits and OpenSeadragon for deep-zoom viewing.

## Technical Context

**Language/Version**: JavaScript (ES2020+ modules), CSS3
**Primary Dependencies**: OpenSeadragon (CDN, deep-zoom viewer)
**Storage**: IndexedDB (Service Worker thumbnail cache)
**Testing**: Manual verification via Chrome DevTools (Performance, Elements, Memory panels)
**Target Platform**: Modern browsers (Chrome, Firefox, Safari) with Web Workers, Service Workers, IntersectionObserver, ResizeObserver
**Project Type**: Single-page web application (no build step)
**Performance Goals**: 60fps scroll at 400px/s, <500ms first thumbnail, <200 DOM nodes
**Constraints**: No framework, no build tooling, vanilla JS only; main thread must not decode
**Scale/Scope**: 100k+ image libraries, single HTML page, ~8 source files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

### Root Constitution (WebViewer v1.0.0)

| Principle | Status | Notes |
|-----------|--------|-------|
| I. Non-Blocking Performance | PASS | Web Workers handle all decode; rAF gates all layout |
| II. Memory Discipline | PASS | objectURL revocation on recycle; bounded cache with LRU eviction |
| III. Decoupled Architecture | PASS | Frontend is a separate subsystem; communicates with backend only via HTTP API |
| IV. Path Security | N/A | Frontend does not handle file paths; all path resolution is server-side |
| V. Portability | N/A | Frontend is browser-based; no Go/CGo concerns |

### Frontend Constitution (Image Viewer Frontend v1.0.0)

| Principle | Status | Notes |
|-----------|--------|-------|
| I. Thread Isolation | PASS | decode-worker.js handles all base64 decode; main thread dispatches via postMessage |
| II. DOM Stability | PASS | VirtualScroller enforces 200-node cap with recycling pool |
| III. GPU Acceleration | PASS | All tile positioning via translate3d; container has will-change + contain: strict |
| IV. Memory Management | PASS | objectURLs revoked on tile recycle and grid reset; ImageLoader tracks all URLs |
| V. Reactive Latency | PASS | rAF-gated scroll handler with single-pending guard; IntersectionObserver for sentinel |

All gates pass. No violations to justify.

## Project Structure

### Documentation (this feature)

```text
specs/003-perf-frontend/
  plan.md              # This file
  research.md          # Phase 0: technology decisions
  data-model.md        # Phase 1: entity definitions
  quickstart.md        # Phase 1: dev workflow
  contracts/
    api.md             # Phase 1: backend API contract
  checklists/
    requirements.md    # Spec quality validation
```

### Source Code

```text
frontend/src/
  index.html           # Entry point, ES module script tag, OSD CDN link
  styles.css           # Grid layout, tile styles, viewer overlay, controls
  app.js               # Orchestrator: init, event wiring, state management
  virtual-scroller.js  # Coordinate-based grid, DOM recycling pool, rAF scroll
  image-loader.js      # LIFO queue, batch API fetch, Worker message dispatch
  decode-worker.js     # Web Worker: base64 -> Blob -> objectURL (postMessage API)
  viewer.js            # OpenSeadragon wrapper, keyboard nav, adjacent prefetch
  url-state.js         # URL query param read/write, popstate handler
  sw.js                # Service Worker: IndexedDB cache, stale-while-revalidate, LRU eviction
```

**Structure Decision**: Single `frontend/src/` directory with flat file layout. No subdirectories needed -- 8 focused modules at ~100-300 lines each. The Go server serves this directory as static files via `--static ./frontend/src`.

## Complexity Tracking

No constitution violations. No complexity justifications needed.
