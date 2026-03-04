<!--
  Sync Impact Report
  Version change: 0.0.0 -> 1.0.0 (MAJOR: initial ratification)
  Modified principles: N/A (initial creation)
  Added sections:
    - Core Principles (5): Thread Isolation, GPU-First Rendering,
      DOM Recycling, Frame Budget Discipline, Offline-First Caching
    - Performance Budgets (new section)
    - Development Workflow (new section)
    - Governance
  Removed sections: None
  Templates requiring updates:
    - .specify/templates/plan-template.md: no update needed
      (Constitution Check section is dynamic)
    - .specify/templates/spec-template.md: no update needed
      (Success Criteria already supports perf metrics)
    - .specify/templates/tasks-template.md: no update needed
      (task categorization is feature-driven, not principle-driven)
  Follow-up TODOs: None
-->

# Image Viewer Frontend Constitution

## Core Principles

### I. Thread Isolation

All heavy data processing MUST execute off the main thread via
Web Workers. This includes sorting, filtering, batch metadata
parsing, and any operation that processes more than a trivial
number of items.

- The main thread is reserved for rendering and user input handling.
- Worker communication MUST use structured-clone-compatible messages
  (transferable objects preferred for large payloads).
- No synchronous computation on the main thread that could block
  a frame (>4ms of JS execution per frame at 60fps).

**Rationale**: A single long-running sort on 10k+ items blocks
the event loop and makes the UI unresponsive. Workers guarantee
the render loop is never starved.

### II. GPU-First Rendering

All grid layout and scrolling MUST use GPU-accelerated CSS
properties (`transform: translate3d`, `will-change: transform`)
to avoid layout thrashing.

- Grid cell positioning MUST use CSS transforms, never `top`/`left`.
- Deep-zoom image interaction MUST use OpenSeadragon (or equivalent
  tile-based renderer) for sub-region loading and smooth pan/zoom.
- CSS `contain: strict` SHOULD be applied to grid cells to limit
  browser layout/paint scope.

**Rationale**: Software-rasterized layout changes trigger full
reflows. GPU-composited transforms run on the compositor thread
and do not block the main thread.

### III. DOM Recycling

The virtual scroller MUST recycle DOM nodes and keep the total
rendered node count below 200, regardless of library size.

- Off-screen cells MUST be returned to a pool and reused for
  newly visible cells.
- No "render everything and hide" strategies. Only visible cells
  (plus a small%.buffer) exist in the DOM at any time.
- Image elements MUST release their `src` (or use
  `URL.revokeObjectURL`) when recycled to free GPU texture memory.

**Rationale**: Thousands of DOM nodes degrade selector matching,
style recalculation, and garbage collection. A fixed ceiling
keeps performance constant as the dataset grows.

### IV. Frame Budget Discipline

All visual updates (scroll position, zoom, pan, animations)
MUST be driven by `requestAnimationFrame`. The UI MUST maintain
a consistent 60fps during user interaction.

- Never use `setTimeout`/`setInterval` for visual updates.
- Expensive per-frame work MUST be batched or deferred
  (e.g., thumbnail decode can lag behind scroll position).
- Input handlers (pointer, wheel) MUST be passive where possible
  to avoid blocking the compositor.

**Rationale**: Dropped frames during zoom/pan/scroll destroy the
perception of direct manipulation. rAF-driven updates align work
with the display refresh and prevent layout thrashing from
redundant mid-frame writes.

### V. Offline-First Caching

Thumbnail data MUST be cached locally using a
Stale-While-Revalidate strategy via Service Workers.

- The Service Worker MUST serve cached thumbnails immediately
  while revalidating in the background.
- Cache storage MUST be bounded (LRU eviction or explicit size
  cap) to prevent unbounded disk usage.
- Full-resolution images are NOT cached by default (fetched
  on-demand via OpenSeadragon tile requests).

**Rationale**: Thumbnail grids must render instantly on repeat
visits. SWR eliminates network latency from the critical path
while still keeping data fresh.

## Performance Budgets

Concrete thresholds that operationalize the principles above.
Violations MUST be treated as bugs.

| Metric | Budget | Measurement |
|--------|--------|-------------|
| Main-thread JS per frame | < 4ms | DevTools Performance panel |
| DOM node count (grid view) | < 200 | `document.querySelectorAll('*').length` on grid container |
| Time to first grid paint | < 500ms | Performance.mark/measure |
| Interaction frame rate | >= 55fps sustained | DevTools FPS meter during pan/zoom |
| Thumbnail cache hit rate | > 90% on second load | Service Worker fetch event logging |

## Development Workflow

- Profile before optimizing. Use Chrome DevTools Performance
  panel recordings to identify actual bottlenecks, not assumed
  ones.
- Every PR that touches rendering or scrolling MUST include a
  before/after frame-rate measurement.
- Worker-bound code MUST be testable in isolation (pure functions
  that accept and return serializable data).
- CSS `will-change` MUST be applied surgically (only to elements
  that animate), never blanket-applied.

## Governance

This constitution is the highest-authority document for frontend
architectural decisions. All code reviews and design proposals
MUST verify compliance with these principles.

- **Amendments** require: (1) a written proposal describing the
  change and its rationale, (2) a performance measurement proving
  no regression, (3) an update to this document with version bump.
- **Versioning** follows semver: MAJOR for principle
  removal/redefinition, MINOR for new principles or material
  expansion, PATCH for clarifications.
- **Compliance** is checked during code review against the
  Performance Budgets table above.

**Version**: 1.0.0 | **Ratified**: 2026-03-04 | **Last Amended**: 2026-03-04
