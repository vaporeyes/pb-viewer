# Tasks: Performance Image Viewer Frontend

**Input**: Design documents from `/specs/003-perf-frontend/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/api.md

**Tests**: Not requested in the specification. Manual verification via Chrome DevTools per quickstart.md.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- **Frontend source**: `frontend/src/`
- **Static served by Go**: `--static ./frontend/src`

---

## Phase 1: Setup

**Purpose**: Create project directory structure and entry-point files

- [x] T001 Create `frontend/src/index.html` with HTML skeleton: viewport meta, link to styles.css, script type=module for app.js, OpenSeadragon CDN script tag, Service Worker registration, grid container (#grid), viewer container (#viewer), toolbar with sort dropdown and zoom slider
- [x] T002 [P] Create `frontend/src/styles.css` with base layout: full-viewport grid container with `contain: strict` and `will-change: transform`, tile class with `position: absolute` and GPU-composited transform, `--tile-size` CSS variable on grid container (default 150px), viewer overlay (hidden by default), toolbar fixed positioning, tile img fade-in via opacity transition, placeholder styling for loading/error states

**Checkpoint**: Browser loads index.html and shows empty grid container with toolbar. No JS functionality yet.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core modules that ALL user stories depend on. No user story can begin until these are complete.

- [x] T003 Create `frontend/src/decode-worker.js` -- Web Worker that listens for postMessage with `{id, base64}` payloads, decodes base64 to Uint8Array via atob(), creates Blob with image/jpeg type, generates objectURL via URL.createObjectURL(), posts back `{id, objectUrl}` to main thread. Must handle batch messages (array of {id, base64} pairs).
- [x] T004 [P] Create `frontend/src/image-loader.js` -- ImageLoader class with: LIFO stack for pending image IDs, `requestBatch(ids)` method that pushes to stack and schedules a flush, `flush()` that pops up to 50 IDs from stack and POSTs to `/api/thumbnails/batch`, dispatches each base64 result to decode Worker via postMessage, `onDecoded(id, objectUrl)` callback registration, `cleanup()` method that revokes all tracked objectURLs, single Worker instance created at construction. Must track all outstanding objectURLs in a Map for revocation.
- [x] T005 [P] Create `frontend/src/virtual-scroller.js` -- VirtualScroller class with: constructor takes container element and `on%.tile{Create,Bind,Recycle}` callbacks, mathematical position calculation (row/col from index, x/y from row/col * tileSize), DOM recycling pool (max 200 tiles), `setItems(totalCount)` to set virtual item count, `setTileSize(px)` to update grid cell size from CSS variable, rAF-gated scroll handler with single-pending boolean guard, ResizeObserver on container for column count recalculation, IntersectionObserver on sentinel element for infinite scroll trigger, `getVisibleRange()` returns {startIndex, endIndex} of currently visible items, `scrollToIndex(index)` for programmatic scroll positioning. Container gets `overflow-y: auto`. Tile positioning exclusively via `transform: translate3d(x, y, 0)`.

**Checkpoint**: decode-worker.js can decode base64 strings off-thread. ImageLoader fetches batch thumbnails and dispatches to Worker. VirtualScroller renders placeholder tiles with correct positioning and recycles them on scroll. DOM node count stays under 200.

---

## Phase 3: User Story 1 - Browse Large Image Library (Priority: P1) -- MVP

**Goal**: User opens the app and scrolls through a grid of thumbnails at 60fps with progressive loading.

**Independent Test**: Load against 10k+ images, scroll at 400px/s for 30s, verify 55+ fps, verify DOM < 200 nodes, verify thumbnails load with LIFO priority.

- [x] T006 [US1] Create `frontend/src/app.js` -- App class that orchestrates all modules: instantiates ImageLoader and VirtualScroller, implements tile lifecycle callbacks (onCreate: create div.tile with child img, onBind: set placeholder + request thumbnail via ImageLoader, onRecycle: revoke objectURL + reset img.src), fetches first page from `GET /api/images?page=1&per_page=50&sort=name&order=asc` on init, maps API response to ImageRecord array (id, filename, path, size, modified, width, height), passes totalCount to VirtualScroller.setItems(), handles ImageLoader.onDecoded by finding the bound tile and setting img.src to objectURL with opacity fade-in
- [x] T007 [US1] Wire infinite scroll in `frontend/src/app.js` -- connect VirtualScroller's IntersectionObserver sentinel callback to fetch next page, increment page counter, append new ImageRecords to images array, call VirtualScroller.setItems(newTotal), guard against concurrent fetches with loading boolean, stop fetching when page >= pages from API response
- [x] T008 [US1] Add sort dropdown handler in `frontend/src/app.js` -- listen for change event on sort select element, parse value as "field-order" (e.g., "name-asc", "date-desc", "size-asc"), call ImageLoader.cleanup() to revoke all objectURLs, reset images array and page counter, fetch page 1 with new sort/order params, call VirtualScroller.setItems(0) then setItems(newTotal) to force full re-render
- [x] T009 [US1] Add shuffle handler in `frontend/src/app.js` -- shuffle button click triggers Fisher-Yates shuffle on the images array (in-place), call ImageLoader.cleanup() to revoke stale objectURLs, call VirtualScroller to re-render with shuffled order, reset scroll position to top
- [x] T010 [US1] Add empty state handling in `frontend/src/app.js` -- when API returns total=0, display centered message "No images found" in grid container, hide sentinel element, handle transition from empty to populated state on subsequent fetches

**Checkpoint**: Grid loads thumbnails, scrolls at 55+ fps, DOM stays under 200 nodes, sort/shuffle work, infinite scroll loads pages progressively. MVP is complete and deployable.

---

## Phase 4: User Story 2 - View Image in Detail (Priority: P2)

**Goal**: User clicks a thumbnail to open a deep-zoom viewer with keyboard navigation.

**Independent Test**: Click thumbnail, verify OSD opens with pan/zoom, press J/K to navigate, press Escape to close, verify grid scroll position preserved.

- [x] T011 [US2] Create `frontend/src/viewer.js` -- Viewer class with: `open(imageRecord, index)` method that shows viewer overlay, initializes OpenSeadragon with `type: 'image'` tile source pointing to image path, `close()` method that destroys OSD instance and hides overlay, `navigate(direction)` method that accepts +1/-1 and calls onNavigate callback, `prefetchAdjacent(images, currentIndex)` that preloads 2 images before and after current via Image() objects
- [x] T012 [US2] Wire keyboard navigation in `frontend/src/app.js` -- add document-level keydown listener (active only when viewer is open): J/ArrowRight/ArrowDown -> navigate(+1), K/ArrowLeft/ArrowUp -> navigate(-1), Escape -> close viewer, F -> toggle document.fullscreenElement. On navigate: bounds-check index against images array, if near end trigger loadMore callback, call viewer.open() with new image, call prefetchAdjacent
- [x] T013 [US2] Wire tile click to viewer in `frontend/src/app.js` -- add click delegation on grid container, match clicks on .tile elements, extract imageId from tile data, find index in images array, call viewer.open(imageRecord, index), save current scrollTop for restoration on close. On viewer close: restore saved scrollTop on grid container.

**Checkpoint**: Clicking a thumbnail opens the OSD viewer. Keyboard shortcuts navigate between images. Adjacent images are prefetched. Escape closes the viewer and restores grid scroll position.

---

## Phase 5: User Story 3 - Deep-Link to a Specific View (Priority: P3)

**Goal**: URL reflects application state; shared URLs restore the same view; browser back/forward works.

**Independent Test**: Change sort and open an image, copy URL, open in new tab, verify same state. Use back button to navigate history.

- [x] T014 [US3] Create `frontend/src/url-state.js` -- UrlState module with: `read()` parses current URL query params and returns {sort, order, imageId} (all optional, with defaults), `write(state)` calls history.pushState with updated query params (only includes non-default values), `replace(state)` calls history.replaceState (for initial load, avoids extra history entry)
- [x] T015 [US3] Integrate UrlState into App init in `frontend/src/app.js` -- on startup, call UrlState.read() to get initial state, set sort dropdown value from URL params, fetch first page with sort/order from URL, if imageId is present in URL, find the image after loading and open viewer
- [x] T016 [US3] Wire UrlState.write() into state changes in `frontend/src/app.js` -- call UrlState.write() when: sort changes (sort dropdown handler), viewer opens (add imageId), viewer closes (remove imageId). On shuffle: clear sort params from URL.
- [x] T017 [US3] Add popstate handler in `frontend/src/app.js` -- listen for window popstate event, call UrlState.read() to get state from new URL, sync sort dropdown and grid if sort changed, open or close viewer based on imageId presence, prevent circular updates (popstate handler should not trigger UrlState.write())

**Checkpoint**: URL updates on every state change. Pasting a URL restores sort order and opens the viewer to the correct image. Browser back/forward navigates state history.

---

## Phase 6: User Story 4 - Adjust Grid Density (Priority: P4)

**Goal**: Zoom slider changes tile size from 50px to 500px via CSS variable with non-linear mapping.

**Independent Test**: Move zoom slider min to max, verify tiles resize, verify scroll position approximately preserved, verify 55+ fps at all sizes.

- [x] T018 [US4] Add zoom slider handler in `frontend/src/app.js` -- listen for input event on zoom range input, map slider value (0-1) to tile size using quadratic curve: `tileSize = 50 + 450 * value * value` (non-linear: finer control at small sizes), set `--tile-size` CSS variable on grid container, call VirtualScroller.setTileSize(newSize) to recalculate column count and reposition visible tiles in a single rAF pass, preserve approximate scroll context by computing centerIndex before resize and calling scrollToIndex(centerIndex) after

**Checkpoint**: Zoom slider smoothly resizes all tiles. Grid repositions correctly at every size. Performance remains above 55fps during zoom changes.

---

## Phase 7: User Story 5 - Instant Load on Return Visit (Priority: P5)

**Goal**: Service Worker caches thumbnails in IndexedDB; return visits load instantly from cache.

**Independent Test**: Browse grid, close tab, reopen. Verify cached thumbnails appear without network requests. Verify stale-while-revalidate updates in background.

- [x] T019 [US5] Create `frontend/src/sw.js` -- Service Worker with: install/activate lifecycle handlers with skipWaiting and clients.claim, fetch event interceptor that matches `GET /api/thumbnail/*` requests, stale-while-revalidate strategy: check IndexedDB for cached blob by image ID, if found serve immediately AND fetch fresh copy in background, if not found fetch from network and cache result, IndexedDB helpers: openDB (create object store if needed), getEntry(id), putEntry(id, blob), updateAccessTime(id)
- [x] T020 [US5] Add LRU eviction to `frontend/src/sw.js` -- after each putEntry, check total cache size (count of entries), if exceeds configurable limit (default 5000 entries), delete entries with oldest accessedAt timestamps until under limit, run eviction asynchronously (do not block the fetch response)
- [x] T021 [US5] Register Service Worker in `frontend/src/index.html` -- add inline script in index.html that calls `navigator.serviceWorker.register('/sw.js')` with appropriate scope, handle registration errors gracefully (log and continue -- app works without SW)

**Checkpoint**: After first visit, cached thumbnails load from IndexedDB on return visits. Stale entries are silently refreshed. Cache stays bounded via LRU eviction.

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: Edge cases, error handling, and performance validation across all stories

- [x] T022 Add error placeholder handling in `frontend/src/app.js` -- when batch API returns errors for specific IDs, set a CSS error class on the tile instead of retrying, display a broken-image placeholder via CSS background
- [x] T023 Add visibility-aware fetching in `frontend/src/image-loader.js` -- listen for document.visibilitychange event, pause flush() scheduling when tab is hidden, resume when tab becomes visible
- [x] T024 [P] Add CSS for edge states in `frontend/src/styles.css` -- error placeholder tile styling, empty state message styling, loading spinner or skeleton pulse animation for tiles awaiting thumbnails
- [x] T025 Run quickstart.md verification checklist -- manually verify all items in specs/003-perf-frontend/quickstart.md verification checklist using Chrome DevTools

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies -- start immediately
- **Foundational (Phase 2)**: Depends on Phase 1 (HTML/CSS structure exists) -- BLOCKS all user stories
- **US1 (Phase 3)**: Depends on Phase 2 (needs decode-worker, image-loader, virtual-scroller)
- **US2 (Phase 4)**: Depends on US1 (needs images array and grid for tile clicks)
- **US3 (Phase 5)**: Depends on US1 + US2 (needs sort state and viewer state to encode in URL)
- **US4 (Phase 6)**: Depends on US1 (needs VirtualScroller for tile size changes)
- **US5 (Phase 7)**: Depends on Phase 1 only (Service Worker is independent of grid logic) -- can run in parallel with US1-US4
- **Polish (Phase 8)**: Depends on all desired user stories being complete

### User Story Dependencies

- **US1 (P1)**: Start after Foundational -- no story dependencies
- **US2 (P2)**: Depends on US1 (needs images array, grid click targets)
- **US3 (P3)**: Depends on US1 + US2 (needs sort state + viewer state for URL encoding)
- **US4 (P4)**: Depends on US1 (needs VirtualScroller.setTileSize)
- **US5 (P5)**: Independent of other stories -- can start after Phase 1

### Within Each User Story

- Core module creation before App integration
- Event handlers after core logic is wired
- Edge case handling after happy path works

### Parallel Opportunities

- Phase 1: T001 and T002 are parallel (HTML and CSS are independent files)
- Phase 2: T003, T004, T005 are all parallel (three independent modules in separate files)
- Phase 3: T008 and T009 are parallel (sort and shuffle handlers are independent features within app.js, but modify the same file -- execute sequentially)
- US4 and US5 can run in parallel with each other (independent modules)
- Phase 8: T022, T023, T024 can partially parallelize (different files for T023 and T024)

---

## Parallel Example: Foundational Phase

```
# All three foundational modules can be built simultaneously:
T003: "Create decode-worker.js" (Web Worker, standalone file)
T004: "Create image-loader.js" (ImageLoader class, standalone file)
T005: "Create virtual-scroller.js" (VirtualScroller class, standalone file)
```

## Parallel Example: After US1 Complete

```
# US4 and US5 can proceed simultaneously:
T018: "Add zoom slider handler" (depends on US1 VirtualScroller)
T019: "Create sw.js" (independent Service Worker, depends only on Phase 1)
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1: Setup (T001-T002)
2. Complete Phase 2: Foundational (T003-T005)
3. Complete Phase 3: US1 - Browse Grid (T006-T010)
4. **STOP and VALIDATE**: Scroll test at 400px/s, DOM count check, memory stability
5. Deploy/demo if ready -- functional scrollable grid with thumbnails

### Incremental Delivery

1. Setup + Foundational -> Foundation ready
2. US1 -> Scrollable grid (MVP!)
3. US2 -> Detail viewer with keyboard nav
4. US3 -> Shareable URLs and browser history
5. US4 -> Zoom slider for grid density
6. US5 -> Offline-capable thumbnail cache (can be done earlier, in parallel)
7. Polish -> Error states, visibility-aware fetching, final verification

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story is independently testable after its phase completes
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- US5 (Service Worker) is uniquely parallelizable since it intercepts network requests independently of grid logic
