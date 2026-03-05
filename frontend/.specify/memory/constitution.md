<!--
Sync Impact Report
==================
Version change: 0.0.0 (initial template) -> 1.0.0
Modified principles: N/A (initial creation)
Added sections:
  - Principle I: Thread Isolation
  - Principle II: DOM Stability
  - Principle III: GPU Acceleration
  - Principle IV: Memory Management
  - Principle V: Reactive Latency
  - Section: Performance Budgets
  - Section: Development Workflow
  - Governance rules
Templates requiring updates:
  - /pb-viewer/.specify/templates/plan-template.md: OK (Constitution Check
    section is dynamically filled from this file)
  - /pb-viewer/.specify/templates/spec-template.md: OK (no changes needed)
  - /pb-viewer/.specify/templates/tasks-template.md: OK (no changes needed)
Follow-up TODOs: None
-->

# Image Viewer Frontend Constitution

## Core Principles

### I. Thread Isolation

All heavy JSON parsing and base64 decoding MUST occur in Web Workers.
The main thread is reserved exclusively for UI interaction, event
handling, and DOM manipulation.

Rationale: Any synchronous computation exceeding 16ms on the main
thread causes a dropped frame. Decode and parse operations on image
data regularly exceed this budget, making off-thread execution
mandatory for consistent 60fps.

Rules:
- Base64-to-blob decoding MUST execute in a dedicated decode Worker.
- Batch API response parsing (JSON) MUST occur in a Worker when the
  payload exceeds 10KB.
- The main thread MUST NOT import or call any decode/parse function
  directly; all such work is dispatched via `postMessage`.
- Worker instantiation MUST happen once at startup; no per-request
  Worker creation.

### II. DOM Stability

The application MUST enforce a DOM recycling policy. The number of
active image tile nodes MUST NOT exceed 200 at any time, regardless
of total dataset size.

Rationale: Each DOM node consumes memory and participates in style
recalculation. Beyond ~200 image nodes, layout and paint costs
exceed the 16ms frame budget during scroll, causing visible jank.

Rules:
- The VirtualScroller MUST maintain a recycling pool of tile elements.
- When a tile scrolls out of the visible viewport plus one screen of
  buffer, it MUST be returned to the pool immediately.
- New tiles entering the viewport MUST reuse pooled elements rather
  than calling `document.createElement`.
- A runtime assertion or periodic check MUST verify the 200-node cap
  in development builds.

### III. GPU Acceleration

All tile positioning MUST use `transform: translate3d(x, y, 0)` to
keep layout on the compositor thread and avoid triggering reflow.

Rationale: CSS `top`/`left` positioning triggers layout recalculation
on every frame during scroll. GPU-composited transforms bypass the
main thread layout pipeline entirely, enabling smooth scrolling even
under heavy decode load.

Rules:
- Tile position MUST be set exclusively via CSS `transform` property
  using `translate3d`.
- The virtual viewport container MUST have `will-change: transform`
  and `contain: strict` to promote it to its own compositor layer.
- No tile styling may use `top`, `left`, `right`, or `bottom` for
  positioning during scroll-driven layout updates.
- Image fade-in animations MUST use `opacity` transitions (compositor-
  friendly) rather than `visibility` or `display` toggles.

### IV. Memory Management

Image `objectURL`s created via `URL.createObjectURL` MUST be
explicitly revoked via `URL.revokeObjectURL` when their associated
tile is recycled. Blob references MUST NOT accumulate during long
scroll sessions.

Rationale: Each `objectURL` holds a strong reference to its backing
Blob in browser memory. Without explicit revocation, a scroll session
over 100k images will leak hundreds of megabytes, eventually causing
tab crashes.

Rules:
- The tile recycling path MUST call `URL.revokeObjectURL` on the
  tile's `img.src` before returning the tile to the pool.
- The ImageLoader MUST track all outstanding objectURLs and provide
  a `cleanup()` method for bulk revocation.
- When the sort order changes or the grid resets, all existing
  objectURLs MUST be revoked before new data loads.
- No objectURL may be created without a corresponding revocation
  path in the recycling or teardown logic.

### V. Reactive Latency

The UI MUST maintain 60fps (16.67ms per frame) during sustained
scroll speeds of 400px/s. All layout updates MUST be driven by
`requestAnimationFrame` (rAF).

Rationale: Users perceive scroll jank at frame drops below 55fps.
The 400px/s threshold represents aggressive but common touch/trackpad
scroll velocity. rAF-gated updates prevent redundant layout work
from stacking across multiple scroll events within a single frame.

Rules:
- Scroll event handlers MUST NOT perform layout reads or writes
  directly; they MUST schedule work via `requestAnimationFrame`.
- Only one rAF callback may be pending at a time (guard with a
  boolean flag to prevent rAF stacking).
- Tile visibility calculations MUST use cached viewport dimensions
  (updated on `ResizeObserver` callback), not live DOM queries.
- IntersectionObserver MUST be used for infinite-scroll sentinel
  detection rather than scroll-position arithmetic.

## Performance Budgets

- **Frame budget**: 16.67ms per frame (60fps) under 400px/s scroll.
- **DOM node cap**: 200 active image tiles maximum.
- **First paint**: Grid skeleton visible within 100ms of navigation.
- **First thumbnail**: First batch of thumbnails decoded and visible
  within 500ms of navigation on localhost.
- **Memory ceiling**: objectURL count MUST NOT exceed visible tiles
  plus one screen buffer (~60 tiles) at any point during scroll.
- **Worker decode latency**: p95 decode time for a single thumbnail
  MUST be under 5ms.

## Development Workflow

- All scroll-path code changes MUST be profiled in Chrome DevTools
  Performance panel before merge. Frame drops below 55fps at 400px/s
  scroll speed are blocking regressions.
- DOM node counts MUST be verified via DevTools Elements panel or
  `document.querySelectorAll('.tile').length` spot checks during
  review.
- Memory leaks from objectURL accumulation MUST be verified via
  DevTools Memory panel (heap snapshot comparison before/after a
  full grid reset).
- No `console.log` in production code; use conditional debug logging
  gated on a `DEBUG` flag.

## Governance

This constitution is the authoritative source of frontend
architectural and performance standards for the Image Viewer. All
frontend code changes MUST comply with these principles. Violations
require explicit justification referencing the specific principle
being exempted.

Amendment procedure:
1. Propose change as a PR modifying this file.
2. Include rationale for the change and impact analysis.
3. Update dependent templates if principle names or constraints change.
4. Version bump follows semver: MAJOR for principle removal/redefinition,
   MINOR for new principles or material expansion, PATCH for wording
   clarifications.

**Version**: 1.0.0 | **Ratified**: 2026-03-05 | **Last Amended**: 2026-03-05
