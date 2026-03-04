# Feature Specification: pb-viewer-frontend

**Feature Branch**: `001-perf-frontend`
**Created**: 2026-03-04
**Status**: Draft
**Input**: User description: "High-performance image viewer frontend with virtual grid, batch loading, OpenSeadragon viewer, URL-synced state, and non-linear zoom."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Browse Large Image Library (Priority: P1)

A user opens the viewer with a library of 100,000+ images. The
grid renders immediately with thumbnails loading progressively.
Scrolling is smooth at 60fps. Only the visible region plus a
small buffer of images is rendered at any time. The user can
scroll from top to bottom without perceivable lag.

**Why this priority**: This is the core experience. Without a
performant grid, the app is unusable for large libraries.

**Independent Test**: Load 100k placeholder items and scroll
continuously for 10 seconds. Measure frame rate and DOM node
count.

**Acceptance Scenarios**:

1. **Given** a library with 100,000 images, **When** the user
   opens the app, **Then** the first screen of thumbnails
   appears within 500ms and scrolling maintains 55+ fps.

2. **Given** the user is scrolling rapidly, **When** new rows
   enter the viewport, **Then** the DOM node count inside the
   grid container stays below 200 nodes at all times.

3. **Given** the grid is displaying items, **When** the user
   scrolls past a region, **Then** off-screen tiles are removed
   from the DOM and their image resources are released.

---

### User Story 2 - View Image in Detail (Priority: P2)

A user clicks a thumbnail to open a deep-zoom viewer. The image
loads progressively (low-res first, then full resolution). The
user can pan and zoom with mouse/trackpad. Keyboard shortcuts
(J/K or Arrow keys) navigate between images. Pressing Escape or
a close button returns to the grid. Pressing F toggles
fullscreen.

**Why this priority**: Viewing images at full resolution is the
primary purpose after browsing.

**Independent Test**: Click any thumbnail, verify OSD initializes
with the correct image URL, navigate with J/K, close with Escape.

**Acceptance Scenarios**:

1. **Given** the grid is visible, **When** the user clicks a
   thumbnail, **Then** the viewer opens with the selected image
   loading progressively at full resolution.

2. **Given** the viewer is open on image N, **When** the user
   presses J or Right Arrow, **Then** the viewer shows image
   N+1 and the URL updates to reflect the current image.

3. **Given** the viewer is open, **When** the user presses
   Escape, **Then** the viewer closes and the grid is visible
   with scroll position preserved.

4. **Given** the viewer is open, **When** the user presses F,
   **Then** the viewer enters fullscreen mode.

---

### User Story 3 - Deep-Link to a Specific View (Priority: P3)

A user shares a URL containing sort, filter, and current image
parameters. The recipient opens the URL and sees the same view
state: correct sort order, applied filters, and (if a viewer
link) the specific image open.

**Why this priority**: Sharing and bookmarking require URL state,
but the app is functional without it.

**Independent Test**: Manually construct a URL with query
parameters and verify the app restores to the correct state on
load.

**Acceptance Scenarios**:

1. **Given** the user has sorted by date and is viewing image
   #42, **When** they copy the URL and open it in a new tab,
   **Then** the app shows images sorted by date with image #42
   open in the viewer.

2. **Given** the URL contains `?sort=size`, **When** the page
   loads, **Then** the grid displays images sorted by file size.

3. **Given** the URL contains `?image=<id>`, **When** the page
   loads, **Then** the viewer opens directly to that image.

---

### User Story 4 - Adjust Grid Density with Zoom (Priority: P3)

The user drags a zoom slider to change thumbnail size from 50px
to 500px. The grid re-calculates column count and repositions
tiles without a full page reflow. The transition feels
instantaneous.

**Why this priority**: Zoom is an ergonomic enhancement; the
default grid size is already usable.

**Independent Test**: Move the zoom slider from min to max and
verify the column count changes, DOM nodes stay < 200, and no
visible layout jank occurs.

**Acceptance Scenarios**:

1. **Given** the grid is visible, **When** the user moves the
   zoom slider from 150px to 50px, **Then** the column count
   increases proportionally and tiles reposition smoothly.

2. **Given** the user holds Ctrl/Cmd and scrolls the mouse
   wheel over the grid, **Then** the zoom level changes in
   the direction of the scroll.

---

### User Story 5 - Offline Thumbnail Access (Priority: P3)

After the user has browsed a set of thumbnails, they can revisit
those thumbnails without a network connection. Cached thumbnails
load instantly. New thumbnails are fetched and cached
transparently.

**Why this priority**: Offline support is a progressive
enhancement; the app works fully online first.

**Independent Test**: Browse 50 thumbnails, go offline (DevTools
network off), refresh, verify cached thumbnails appear.

**Acceptance Scenarios**:

1. **Given** the user has previously viewed thumbnails, **When**
   the page reloads, **Then** cached thumbnails display
   instantly while fresh data is fetched in the background.

2. **Given** the cache has grown beyond its size limit, **When**
   new thumbnails are cached, **Then** the least recently
   accessed entries are evicted.

---

### Edge Cases

- What happens when the backend is unreachable? The app falls
  back to demo mode with placeholder images.
- What happens when a thumbnail fails to load? The tile shows
  an error state and does not retry indefinitely.
- What happens when the browser window is resized during
  scroll? The grid recalculates columns via ResizeObserver and
  repositions tiles without losing scroll position.
- What happens when the user navigates past the last loaded
  page? More images are fetched automatically (infinite scroll).
- What happens when the user zooms to an extreme (50px)? Info
  overlays are hidden; only the thumbnail image is shown.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The grid MUST calculate column count from viewport
  width and current cell size without querying individual tile
  dimensions.
- **FR-002**: The grid MUST render only the visible rows plus a
  configurable buffer (default: 3 rows above and below).
- **FR-003**: The grid MUST recycle DOM nodes from a pool rather
  than creating/destroying elements on scroll.
- **FR-004**: The image loader MUST batch thumbnail requests
  using the `/api/thumbnails/batch` endpoint (up to 50 IDs per
  request).
- **FR-005**: The image loader MUST use a priority queue where
  items closest to the current viewport center load first (LIFO
  for viewport-visible items).
- **FR-006**: The viewer MUST use OpenSeadragon for pan/zoom with
  progressive loading (low-res placeholder, then full image).
- **FR-007**: The viewer MUST support keyboard navigation: J/Right
  for next, K/Left for previous, Escape to close, F for
  fullscreen.
- **FR-008**: The URL MUST reflect current sort order, active
  filters, and (when the viewer is open) the current image ID.
- **FR-009**: The zoom slider MUST support a range of 50px to
  500px with non-linear scaling (finer control at small sizes).
- **FR-010**: Zoom changes MUST reposition tiles using CSS
  transforms only -- no reflow of the layout.
- **FR-011**: The app MUST cache thumbnails locally using a
  service worker with stale-while-revalidate strategy.
- **FR-012**: The thumbnail cache MUST have a bounded size with
  LRU eviction.

### Key Entities

- **ImageRecord**: An image in the library with id, filename,
  dimensions, file size, and modification date. Sourced from
  the Go backend API.
- **ThumbnailCache**: A local store of previously fetched
  thumbnail images, keyed by image ID, with access timestamps
  for LRU eviction.
- **ViewerState**: The current state of the detail viewer
  including which image is displayed and whether fullscreen is
  active.
- **GridState**: The current grid configuration including zoom
  level, sort order, scroll position, and visible range.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Users can scroll through 100,000 images at 55+
  fps sustained, with no visible stutter or jank.
- **SC-002**: The first screen of thumbnails appears within
  500ms of page load.
- **SC-003**: The DOM contains fewer than 200 nodes inside the
  grid container at all times, regardless of library size.
- **SC-004**: Thumbnail images currently visible in the viewport
  begin loading within 100ms of entering the visible area.
- **SC-005**: Previously viewed thumbnails load instantly (< 50ms)
  on subsequent visits via local cache.
- **SC-006**: A shared URL containing sort, filter, and image
  parameters reproduces the exact same view state when opened.
- **SC-007**: Zoom slider changes are reflected in the grid
  within one animation frame (16ms) with no layout reflow.
