# Feature Specification: Performance Image Viewer Frontend

**Feature Branch**: `003-perf-frontend`
**Created**: 2026-03-05
**Status**: Draft
**Input**: User description: "Define the specification for a next-gen Image Viewer Frontend with virtualization engine, decode worker, priority loading, persistent cache, zoom-grid, and deep-zoom navigation."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Browse Large Image Library (Priority: P1)

A user opens the application and sees a grid of image thumbnails. The grid loads progressively as they scroll. Even with 100,000+ images in the library, scrolling remains smooth and responsive. The grid calculates cell positions mathematically rather than relying on DOM measurement, and only the visible portion of the grid (plus a small buffer) exists in the DOM at any time.

**Why this priority**: This is the foundational interaction. Every other feature depends on the grid rendering correctly and performantly. Without a smooth browsing experience, no other feature matters.

**Independent Test**: Load the application against a library of 10,000+ images. Scroll at sustained speed. Verify visual smoothness, verify thumbnail loading, verify memory stability over extended scroll sessions.

**Acceptance Scenarios**:

1. **Given** a library with 10,000+ indexed images, **When** the user opens the application, **Then** the grid skeleton is visible within 100ms and the first batch of thumbnails appears within 500ms.
2. **Given** the grid is displayed, **When** the user scrolls at 400px/s for 30 seconds, **Then** the frame rate remains above 55fps with no visible stutter.
3. **Given** the user scrolls rapidly through 5,000 rows, **When** they stop, **Then** the currently visible thumbnails load within 1 second (visible images load first due to priority ordering).
4. **Given** a long scroll session, **When** images leave the viewport, **Then** their memory is reclaimed and the DOM never contains more than 200 active image tile nodes.

---

### User Story 2 - View Image in Detail (Priority: P2)

A user clicks a thumbnail to open a full-resolution deep-zoom viewer. They can pan and zoom freely at any magnification level. Keyboard shortcuts allow navigating to adjacent images without returning to the grid. Adjacent high-resolution images are prefetched in the background so navigation feels instant.

**Why this priority**: Viewing images at full detail is the primary purpose of the application after discovery. Pan/zoom and keyboard navigation are core to an image-review workflow.

**Independent Test**: Click any thumbnail, verify the full-resolution image loads with pan/zoom capability, navigate with keyboard between images, close the viewer and verify the grid returns to the correct scroll position.

**Acceptance Scenarios**:

1. **Given** the grid is displayed, **When** the user clicks a thumbnail, **Then** a full-screen deep-zoom viewer opens displaying the high-resolution image.
2. **Given** the viewer is open, **When** the user presses J/K or arrow keys, **Then** the viewer navigates to the next/previous image in the current sort order.
3. **Given** the user is viewing image N, **When** the viewer is open, **Then** images N-2 through N+2 are prefetched in the background.
4. **Given** the viewer is open, **When** the user presses Escape, **Then** the viewer closes and the grid is visible at the same scroll position as before.
5. **Given** the viewer is open, **When** the user presses F, **Then** the browser enters fullscreen mode.

---

### User Story 3 - Deep-Link to a Specific View (Priority: P3)

A user bookmarks or shares a URL that encodes the current application state (sort order, viewed image). When another user opens that URL, they see the exact same view. Browser back/forward buttons navigate through state changes.

**Why this priority**: Deep-linking enables collaboration and workflow continuity. It depends on the grid (US1) and viewer (US2) being functional first.

**Independent Test**: Change sort order and open an image, copy the URL, open it in a new tab, and verify the same state is restored.

**Acceptance Scenarios**:

1. **Given** the user changes sort order to "date descending", **When** they copy the URL, **Then** the URL contains the sort parameter.
2. **Given** the user opens image X in the viewer, **When** they copy the URL, **Then** the URL contains the image identifier.
3. **Given** a URL with sort and image parameters, **When** a user navigates to it, **Then** the grid loads with the correct sort order and the viewer opens to the specified image.
4. **Given** the user navigates through multiple state changes, **When** they press the browser back button, **Then** the previous state is restored.

---

### User Story 4 - Adjust Grid Density (Priority: P4)

A user adjusts a zoom slider to change the size of thumbnails in the grid. The grid smoothly transitions between small (50px) and large (500px) tile sizes. The zoom is non-linear, providing finer control at smaller sizes where density changes are more impactful.

**Why this priority**: Grid density controls enhance the browsing experience but are not required for core functionality. This depends on the virtualization engine (US1) working correctly at varying tile sizes.

**Independent Test**: Move the zoom slider from minimum to maximum, verify tiles resize smoothly, verify the grid recalculates positions correctly at each size.

**Acceptance Scenarios**:

1. **Given** the grid is displayed, **When** the user adjusts the zoom slider, **Then** tile sizes update smoothly from 50px to 500px without layout jumps.
2. **Given** the zoom changes, **When** the grid reflows, **Then** the currently centered content remains approximately centered.
3. **Given** any zoom level, **When** the user scrolls, **Then** performance remains above 55fps.

---

### User Story 5 - Instant Load on Return Visit (Priority: P5)

A user revisits the application after having browsed it previously. Previously viewed thumbnails appear instantly from a local cache, while the application checks for updates in the background. The cache automatically manages its size to avoid consuming excessive storage.

**Why this priority**: Caching improves perceived performance on repeat visits but requires all other features to be functional first. A stale-while-revalidate strategy ensures the user always sees content immediately.

**Independent Test**: Browse the grid, close the tab, reopen it, and verify thumbnails for previously viewed images appear immediately without network requests.

**Acceptance Scenarios**:

1. **Given** the user has previously viewed thumbnails, **When** they revisit the application, **Then** cached thumbnails display immediately while fresh data is fetched in the background.
2. **Given** the cache contains stale data, **When** updated data arrives, **Then** the displayed thumbnails are silently updated.
3. **Given** the cache grows beyond its size limit, **When** new thumbnails are cached, **Then** the least-recently-used entries are evicted automatically.

---

### Edge Cases

- What happens when the backend returns an error for a subset of thumbnails in a batch request? The grid MUST display a placeholder for failed thumbnails and not block rendering of successful ones.
- What happens when the user scrolls faster than thumbnails can load? The priority queue MUST cancel or deprioritize requests for tiles that have already left the viewport.
- What happens when the browser tab is hidden during a long prefetch? Background fetching MUST pause when the tab is not visible to conserve resources.
- What happens when the user resizes the browser window? The grid MUST recalculate column count and reposition all visible tiles without losing scroll context.
- What happens when the library has zero images? The application MUST display a meaningful empty state, not a blank screen.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST render a scrollable grid of image thumbnails using virtual scrolling with mathematical position calculation (no DOM measurement for layout).
- **FR-002**: The system MUST limit the active DOM tile count to a maximum of 200 nodes at all times, using a recycling pool for tile elements.
- **FR-003**: The system MUST process all thumbnail decode operations (base64-to-blob conversion) in a dedicated background thread, never on the main UI thread.
- **FR-004**: The system MUST use a LIFO request queue so that images entering the viewport take loading priority over images leaving it.
- **FR-005**: The system MUST support sorting the grid by name, date, and size, in ascending or descending order.
- **FR-006**: The system MUST support shuffling the grid into a random order.
- **FR-007**: The system MUST provide a deep-zoom viewer for full-resolution images with pan, zoom, and keyboard navigation (J/K/arrows for prev/next, Escape to close, F for fullscreen).
- **FR-008**: The system MUST prefetch high-resolution images for at least 2 adjacent items in each direction when the viewer is open.
- **FR-009**: The system MUST synchronize application state (sort order, current image) to the URL and support browser back/forward navigation.
- **FR-010**: The system MUST support non-linear grid zoom from 50px to 500px tile size via a single CSS variable update on the container.
- **FR-011**: The system MUST implement a persistent thumbnail cache using a stale-while-revalidate strategy that survives page reloads.
- **FR-012**: The system MUST revoke all image object URLs when their associated tiles are recycled or the grid resets, to prevent memory leaks.
- **FR-013**: The system MUST use GPU-composited transforms (translate3d) for all tile positioning to avoid layout reflow during scroll.
- **FR-014**: The system MUST gate all scroll-driven layout updates through requestAnimationFrame with single-pending-callback enforcement.
- **FR-015**: The system MUST load thumbnails from the backend batch API (POST with array of IDs, response contains base64-encoded image data).
- **FR-016**: The system MUST use infinite scroll with a sentinel element observed via IntersectionObserver to trigger loading of the next page.

### Key Entities

- **ImageRecord**: Represents a single image in the library. Attributes: unique identifier, display name, file size, modification date, relative path. Source: backend list API.
- **Tile**: A recycled DOM element representing one grid cell. Attributes: current image record binding, loaded/placeholder state, object URL reference, grid position (row, column).
- **ThumbnailBlob**: Decoded thumbnail image data. Attributes: image identifier, blob reference, object URL, cache timestamp.
- **ViewerState**: Current state of the detail viewer. Attributes: open/closed, current image index, zoom level, pan position.
- **GridState**: Current state of the grid. Attributes: sort field, sort order, zoom level (tile size), scroll offset, total item count, loaded page count.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The grid MUST maintain 55+ fps during sustained scrolling at 400px/s with 10,000+ images in the library.
- **SC-002**: The first batch of visible thumbnails MUST appear within 500ms of page load on localhost.
- **SC-003**: The DOM MUST never contain more than 200 active image tile nodes during any interaction.
- **SC-004**: Memory usage MUST remain stable (no growth trend) during a 60-second continuous scroll session, as measured by heap snapshot comparison.
- **SC-005**: Navigating between images in the viewer using keyboard shortcuts MUST display the next image within 200ms when prefetched.
- **SC-006**: On return visits, previously cached thumbnails MUST display without any network request to the origin server.
- **SC-007**: Adjusting the zoom slider MUST update all visible tile sizes within a single animation frame (under 16ms).

## Assumptions

- The Go backend provides `/api/images` (paginated list), `/api/thumbnails/batch` (POST, up to 50 IDs, returns base64 map), and `/api/thumbnails/{id}` (single thumbnail) endpoints.
- Thumbnails are JPEG format, returned as base64-encoded strings in batch responses.
- The backend handles image indexing and thumbnail generation; the frontend is a pure presentation layer.
- The application runs in modern browsers (Chrome, Firefox, Safari) that support Web Workers, Service Workers, IntersectionObserver, ResizeObserver, and CSS `contain`.
- OpenSeadragon (or equivalent deep-zoom library) is loaded from a CDN for the detail viewer.
