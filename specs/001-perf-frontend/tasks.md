# Tasks: pb-viewer-frontend

**Input**: Design documents from `/specs/001-perf-frontend/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/api.md

**Tests**: No test framework specified. Verification is manual via DevTools Performance panel.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

---

## Phase 1: Setup

**Purpose**: Create the `frontend/src/` directory structure and base files

- [x] T001 Create directory structure `frontend/src/` per plan.md project layout
- [x] T002 Create base `frontend/src/styles.css` with grid container, viewport, tile, and viewer layout styles (use `position: absolute` initially; GPU hints added in Phase 7)
- [x] T003 [P] Create `frontend/src/index.html` with `<script type="module">` imports for all JS modules, OpenSeadragon CDN link, and HTML structure (header, grid-container, viewerContainer, sidebar) matching existing `static/index.html`

**Checkpoint**: Directory exists, `index.html` loads in browser with empty grid container.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared modules that ALL user stories depend on

**CRITICAL**: No user story work can begin until this phase is complete.

- [x] T004 Implement `decode-worker.js` Web Worker in `frontend/src/decode-worker.js` -- listen for `{ type: "decode", requestId, thumbnails }` messages, convert each base64 string to a Blob via `atob` + `Uint8Array`, post back `{ type: "decoded", requestId, results }` with Blobs
- [x] T005 Implement `ImageLoader` class in `frontend/src/image-loader.js` -- priority queue (LIFO for viewport items), batch requester using `POST /api/thumbnails/batch` (max 50 IDs, 50ms debounce), Worker integration for base64 decode, `loadImage(url, priority, isThumbnail)` public API, in-memory Map cache for loaded object URLs
- [x] T006 Implement `VirtualScroller` class in `frontend/src/virtual-scroller.js` -- mathematical offset calculation (row = floor(index / cols), col = index % cols), DOM recycling pool (create tile -> pool -> reuse), `translate3d(x, y, 0)` positioning, `requestAnimationFrame`-driven scroll handler, `ResizeObserver` for column recalculation, IntersectionObserver sentinel for infinite scroll, `< 200` DOM node cap, `setItems()` / `addItems()` / `updateZoom()` public API
- [x] T007 [P] Implement `createTile(item, index)` and `recycleTile(tile)` helper functions inside `frontend/src/virtual-scroller.js` -- tile creation populates `data-index`, `data-id`, image element with lazy/async attributes; recycling clears `img.src`, revokes object URLs, returns tile to pool

**Checkpoint**: ImageLoader can fetch and decode a batch of thumbnails via Worker. VirtualScroller renders a set of items with recycled tiles and maintains < 200 DOM nodes during scroll.

---

## Phase 3: User Story 1 - Browse Large Image Library (Priority: P1)

**Goal**: Users can scroll through 100k+ images at 55+ fps with < 200 DOM nodes.

**Independent Test**: Load the app, verify thumbnails appear within 500ms, scroll continuously, confirm no jank and DOM count stays below 200 (DevTools Elements panel).

### Implementation for User Story 1

- [x] T008 [US1] Implement `App` class in `frontend/src/app.js` -- constructor initializes ImageLoader and VirtualScroller, `checkServerConnection()` fetches `GET /api/images?page=1&per_page=1` to get total count (fallback to demo mode if unreachable), `loadInitialImages()` fetches first page and calls `scroller.setItems()`, `loadMoreImages()` fetches next page and calls `scroller.addItems()`
- [x] T009 [US1] Wire infinite scroll in `frontend/src/app.js` -- pass `this` as archive reference to VirtualScroller so sentinel triggers `loadMoreImages()` when user scrolls near bottom, implement `hasMore()` check
- [x] T010 [US1] Implement server data mapping in `frontend/src/app.js` -- `loadFromServer(page)` fetches `GET /api/images?page=N&per_page=50&sort=name` and maps response to ImageRecord format `{ id, title, thumbnail, full, date, size, width, height }`
- [x] T011 [US1] Implement `generateDemoImages(start, count)` fallback in `frontend/src/app.js` for when backend is unreachable (use picsum.photos placeholder URLs)
- [x] T012 [US1] Add sort dropdown handler in `frontend/src/app.js` -- listen to `#sortBy` change event, call `resetAndReload()` which clears images array and re-fetches from page 0 with new sort param
- [x] T013 [US1] Add shuffle button handler in `frontend/src/app.js` -- Fisher-Yates shuffle on `this.images` array, then `scroller.setItems(this.images)`
- [x] T014 [US1] Wire click handler on grid tiles in `frontend/src/virtual-scroller.js` -- delegate click on `.image-tile` to emit a callback (or call `archive.openViewer(index)`) using `tile.dataset.index`

**Checkpoint**: User Story 1 fully functional -- grid loads thumbnails, scrolls at 55+ fps, DOM stays < 200 nodes, sort/shuffle work, infinite scroll loads more pages.

---

## Phase 4: User Story 2 - View Image in Detail (Priority: P2)

**Goal**: Click thumbnail to open OpenSeadragon viewer with keyboard navigation.

**Independent Test**: Click any thumbnail, verify OSD renders the full image. Press J (next), K (prev), Escape (close), F (fullscreen). Confirm grid scroll position is preserved on close.

### Implementation for User Story 2

- [x] T015 [US2] Implement `Viewer` class in `frontend/src/viewer.js` -- `open(imageRecord, index)` initializes or updates OpenSeadragon with `{ type: 'image', url: imageRecord.full, buildPyramid: false }`, shows `#viewerContainer`, hides `#gridView`, sets `#imageInfo` text
- [x] T016 [US2] Implement `close()` method in `frontend/src/viewer.js` -- hide viewer, show grid, call `this.osd.close()`, restore focus to grid
- [x] T017 [US2] Implement keyboard handler in `frontend/src/viewer.js` -- register `keydown` listener when viewer opens, remove on close; J/ArrowRight -> `navigate(1)`, K/ArrowLeft -> `navigate(-1)`, Escape -> `close()`, F -> toggle `requestFullscreen()` on `#openseadragon-viewer`
- [x] T018 [US2] Implement `navigate(direction)` in `frontend/src/viewer.js` -- calculate newIndex, bounds-check against images array length, call `open()` with new image, trigger `loadMore` callback if navigating past loaded images
- [x] T019 [US2] Implement adjacent image preloading in `frontend/src/viewer.js` -- on `open()`, preload 2 images before and after current index using `new Image().src = url`
- [x] T020 [US2] Wire viewer into `App` class in `frontend/src/app.js` -- `openViewer(index)` creates/calls `Viewer.open()`, pass images array and loadMore callback; tile click handler (T014) triggers `openViewer`

**Checkpoint**: User Story 2 fully functional -- viewer opens, OSD pan/zoom works, J/K/Escape/F keyboard shortcuts work, grid scroll position preserved on close.

---

## Phase 5: User Story 3 - Deep-Link to a Specific View (Priority: P3)

**Goal**: URL reflects current app state; shared URLs restore the same view.

**Independent Test**: Navigate to `?sort=size&image=<valid-id>`, verify sort dropdown shows "size" and viewer opens to that image.

### Implementation for User Story 3

- [x] T021 [US3] Implement `UrlState` module in `frontend/src/url-state.js` -- `read()` parses `?sort=`, `?filter=`, `?image=` from `window.location.search` and returns `{ sort, filter, imageId }`; `write(state)` calls `history.pushState` with updated query string
- [x] T022 [US3] Integrate `UrlState.read()` into `App.init()` in `frontend/src/app.js` -- on startup, read URL state, set sort dropdown value, pass sort param to `loadFromServer()`, if `imageId` present then open viewer to that image after initial load
- [x] T023 [US3] Integrate `UrlState.write()` into state-changing actions in `frontend/src/app.js` -- call `UrlState.write()` when sort changes, when viewer opens/closes (add/remove `image` param), when filter changes
- [x] T024 [US3] Handle `popstate` event in `frontend/src/app.js` -- listen for browser back/forward, read new URL state, update app accordingly (change sort, open/close viewer)

**Checkpoint**: User Story 3 fully functional -- URLs reflect state, shared URLs restore correct view, browser back/forward works.

---

## Phase 6: User Story 4 - Adjust Grid Density with Zoom (Priority: P3)

**Goal**: Non-linear zoom slider (50-500px) updates grid without reflow.

**Independent Test**: Drag zoom slider from min to max, verify column count changes, tiles reposition via transform, no jank.

### Implementation for User Story 4

- [x] T025 [US4] Implement zoom controls in `frontend/src/app.js` -- bind `#zoomSlider` input event (range 50-500, non-linear: use `Math.pow` mapping for finer control at small sizes), `#zoomIn`/`#zoomOut` click events with step delta, Ctrl/Cmd+wheel on `.grid-container` with `{ passive: false }` for zoom
- [x] T026 [US4] Implement `updateZoom(cellSize)` in `frontend/src/virtual-scroller.js` -- recalculate `columnsPerRow`, `gap` (proportional to cell size), `totalRows`, content height; reposition all visible tiles via `translate3d`; adjust `imagesPerPage` based on viewport/tile area ratio
- [x] T027 [US4] Add tile info visibility toggle in `frontend/src/virtual-scroller.js` -- in `createTile()`, only add `.tile-info` overlay (title, date) when `cellSize > 100`; hide info at small zoom levels

**Checkpoint**: User Story 4 fully functional -- slider/wheel/buttons change tile size, grid repositions smoothly, column count adapts.

---

## Phase 7: User Story 5 - Offline Thumbnail Access (Priority: P3)

**Goal**: Service Worker caches thumbnails in IndexedDB with SWR and LRU eviction.

**Independent Test**: Browse 50 thumbnails, go offline in DevTools, refresh, verify cached thumbnails appear instantly.

### Implementation for User Story 5

- [x] T028 [US5] Implement Service Worker in `frontend/src/sw.js` -- `install` event (skip waiting), `activate` event (claim clients), `fetch` event listener that intercepts `GET /api/thumbnail/{32-hex-char-id}` requests only
- [x] T029 [US5] Implement IndexedDB helper functions in `frontend/src/sw.js` -- `openDB()` opens/creates `thumbnail-cache` object store with `id` keyPath and `accessedAt` index; `getCached(id)` returns Blob or null; `putCached(id, blob)` stores with current timestamp; `evictOldest()` deletes oldest 500 entries when count exceeds 2000
- [x] T030 [US5] Implement stale-while-revalidate fetch strategy in `frontend/src/sw.js` -- on thumbnail fetch: check IndexedDB, if cached return cached Response immediately AND fetch fresh copy in background (compare ETag, update store if changed); if not cached, fetch from network, store in IndexedDB, return response
- [x] T031 [US5] Add Service Worker registration in `frontend/src/index.html` -- register `sw.js` on `window.load`, log registration status
- [x] T032 [US5] [P] Add `postMessage` handler in `frontend/src/sw.js` for cache management -- handle `{ action: 'clearCache' }` (delete all IndexedDB entries) and `{ action: 'getCacheSize' }` (count entries + estimate byte size), respond via `MessageChannel`

**Checkpoint**: User Story 5 fully functional -- thumbnails cached in IndexedDB, SWR serves cached versions instantly, LRU eviction prevents unbounded growth.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: GPU CSS optimization and final integration

- [x] T033 [P] Add GPU-optimized CSS properties in `frontend/src/styles.css` -- `.image-tile { contain: strict; will-change: transform; }`, `.virtual-viewport { contain: layout style; }`, `.tile-image { will-change: opacity; }` for fade-in, remove any remaining `top`/`left` positioning from tile classes
- [x] T034 [P] Add passive event listener flags in `frontend/src/virtual-scroller.js` -- ensure scroll and wheel listeners use `{ passive: true }` where no `preventDefault` is needed
- [x] T035 Remove legacy code references in `frontend/src/app.js` -- ensure no `setInterval` timers for memory/cache monitoring remain (constitution: no timers for non-visual main-thread work), remove `CacheManager` class (replaced by SW `postMessage`)
- [ ] T036 Verify performance budgets -- open DevTools Performance panel, record 10s scroll through 1000+ images, confirm: main-thread JS < 4ms/frame, DOM nodes < 200, fps >= 55, first paint < 500ms
- [x] T037 Update Go server `StaticDir` config to point to `frontend/src/` -- modify `cmd/server/main.go` or its flag default so the server serves the new frontend files

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies -- start immediately
- **Foundational (Phase 2)**: Depends on Phase 1 (directory exists)
- **User Story 1 (Phase 3)**: Depends on Phase 2 (loader + scroller ready)
- **User Story 2 (Phase 4)**: Depends on Phase 3 (grid + app.js exist, tile click wired)
- **User Story 3 (Phase 5)**: Depends on Phase 3 (app.js state-changing actions exist)
- **User Story 4 (Phase 6)**: Depends on Phase 3 (scroller + app.js exist)
- **User Story 5 (Phase 7)**: Depends on Phase 1 (index.html exists for SW registration) -- can run in parallel with US2-US4
- **Polish (Phase 8)**: Depends on all user stories complete

### User Story Dependencies

- **US1 (P1)**: Blocks US2, US3, US4 (they need the grid and app.js)
- **US2 (P2)**: Independent after US1; no dependency on US3/US4/US5
- **US3 (P3)**: Independent after US1; no dependency on US2/US4/US5
- **US4 (P3)**: Independent after US1; no dependency on US2/US3/US5
- **US5 (P3)**: Independent after Phase 1; can run in parallel with US1-US4

### Within Each User Story

- Models/helpers before services
- Services before UI wiring
- Core implementation before edge cases
- Story complete before moving to next priority

### Parallel Opportunities

- T002 and T003 can run in parallel (different files)
- T004 and T005 are sequential (T005 depends on T004's Worker)
- T006 and T007 are sequential (T007 is part of T006's module)
- US2, US3, US4 can all start in parallel after US1 completes
- US5 can start after Phase 1, in parallel with everything else
- T033 and T034 can run in parallel (different files)

---

## Parallel Example: User Story 1

```bash
# After Phase 2 completes, launch US1 tasks:
# Sequential within US1:
Task: T008 "Implement App class in frontend/src/app.js"
Task: T009 "Wire infinite scroll in frontend/src/app.js"
Task: T010 "Implement server data mapping in frontend/src/app.js"
Task: T011 "Implement demo image fallback in frontend/src/app.js"
Task: T012 "Add sort dropdown handler in frontend/src/app.js"
Task: T013 "Add shuffle button handler in frontend/src/app.js"
Task: T014 "Wire click handler on grid tiles in frontend/src/virtual-scroller.js"
```

## Parallel Example: After US1 Complete

```bash
# These can run in parallel (different files, independent stories):
Agent A: T015-T020 (US2 - viewer.js)
Agent B: T021-T024 (US3 - url-state.js)
Agent C: T025-T027 (US4 - zoom in app.js + scroller)
Agent D: T028-T032 (US5 - sw.js)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup (T001-T003)
2. Complete Phase 2: Foundational (T004-T007)
3. Complete Phase 3: User Story 1 (T008-T014)
4. **STOP and VALIDATE**: Scroll 1000+ images, check fps and DOM count
5. Deploy/demo if ready

### Incremental Delivery

1. Setup + Foundational -> Foundation ready
2. Add US1 -> Test independently -> Deploy (MVP!)
3. Add US2 -> Test viewer -> Deploy
4. Add US3 + US4 in parallel -> Test deep-links + zoom -> Deploy
5. Add US5 -> Test offline -> Deploy
6. Polish (Phase 8) -> Final performance validation

### Parallel Team Strategy

With multiple agents after US1:

1. Complete Setup + Foundational + US1 together
2. Once US1 done:
   - Agent A: US2 (viewer.js)
   - Agent B: US3 (url-state.js)
   - Agent C: US4 (zoom logic)
   - Agent D: US5 (sw.js)
3. All stories complete independently
4. Polish phase as final pass

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- No test framework -- verification is manual DevTools profiling
- All files are ES modules (`export`/`import`), loaded via `<script type="module">`
