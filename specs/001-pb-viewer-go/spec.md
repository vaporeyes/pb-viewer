# Feature Specification: pb-viewer-go

**Feature Branch**: `001-pb-viewer-go`
**Created**: 2026-03-03
**Status**: Draft
**Input**: User description: "Go-based high-performance image server with recursive scanning, SQLite metadata index, thumbnail API, and frontend compatibility"

## User Scenarios & Testing

### User Story 1 - Browse Image Library (Priority: P1)

A user opens the web interface and sees a paginated list of all images discovered on disk. They can sort by date, file size, or name, and search by filename. The list loads quickly even with 10,000+ images in the library.

**Why this priority**: This is the core read path. Without browsing, no other feature delivers value.

**Independent Test**: Navigate to the web UI, confirm images appear in a paginated list, verify sort and search controls filter results correctly.

**Acceptance Scenarios**:

1. **Given** 10,000+ images exist in the configured root directory, **When** the user loads the image list page, **Then** the first page of results appears within 2 seconds with pagination controls.
2. **Given** images are listed, **When** the user sorts by date descending, **Then** results re-order with the most recently modified image first.
3. **Given** images are listed, **When** the user searches for "vacation", **Then** only images whose filenames contain "vacation" appear.
4. **Given** the user is on page 1 of results, **When** they click "next page", **Then** the next batch of results loads without a full page reload.

---

### User Story 2 - View Thumbnails (Priority: P1)

A user sees thumbnail previews alongside image entries in the list. Thumbnails generate on first request and are served from cache on subsequent requests. A batch endpoint supports loading multiple thumbnails in a single request for grid views.

**Why this priority**: Thumbnails are essential for visual browsing. Without them the image list is just filenames.

**Independent Test**: Request a single thumbnail by ID; request a batch of thumbnails; verify cached thumbnails return faster than first-generation requests.

**Acceptance Scenarios**:

1. **Given** an image exists in the index, **When** the user requests its thumbnail, **Then** a JPEG thumbnail is returned at a standard preview size.
2. **Given** a thumbnail was previously generated, **When** the same thumbnail is requested again, **Then** it is served from cache without re-processing.
3. **Given** the user requests a batch of 20 thumbnails, **When** the batch endpoint responds, **Then** all 20 thumbnails are returned as base64-encoded JPEGs in a single response.
4. **Given** 50 concurrent thumbnail requests arrive, **When** the server processes them, **Then** CPU usage remains bounded (no runaway goroutine creation) and all requests complete.

---

### User Story 3 - Automatic Library Discovery (Priority: P2)

When the server starts, it recursively scans the configured image root directory and indexes all discovered images with their metadata (dimensions, modification date, file size). New or changed files are detected on subsequent scans.

**Why this priority**: Scanning populates the index that US1 and US2 depend on, but it runs automatically in the background and does not require direct user interaction.

**Independent Test**: Start the server pointed at a directory with known images, verify all images appear in the index with correct metadata. Add a new image to the directory, trigger a rescan, confirm the new image appears.

**Acceptance Scenarios**:

1. **Given** a directory containing 500 images in nested subdirectories, **When** the server starts and completes its initial scan, **Then** all 500 images are indexed with correct file paths, dimensions, and modification dates.
2. **Given** a completed scan, **When** a new image is added to the root directory, **Then** the next scan detects and indexes it.
3. **Given** a previously indexed image is deleted from disk, **When** the next scan runs, **Then** the image is removed from the index.
4. **Given** an image's modification date changes, **When** the next scan runs, **Then** the index entry is updated with new metadata.

---

### Edge Cases

- **Missing root directory**: If the configured image root does not exist or is not readable, the server MUST log an error and exit at startup rather than running with an empty index.
- **Corrupt/unreadable images**: The scanner MUST skip corrupt or unreadable files, log a warning with the file path and error, and continue scanning remaining files. These files MUST NOT appear in the index.
- **Thumbnail for missing file**: If a thumbnail is requested for an image whose source file no longer exists on disk, the server MUST return a 404 response. The stale index entry will be cleaned up on the next scan.
- **Extremely large images**: Thumbnail generation MUST handle images up to 100MP. The worker pool bounds concurrency to prevent memory exhaustion. No per-image size limit is enforced; if decoding fails due to memory, the error is logged and a 500 is returned for that thumbnail.
- **SQLite locked/corrupted**: The server uses WAL mode and busy_timeout to handle transient locks. If the database is unrecoverably corrupted at startup, the server MUST log an error and exit. A future enhancement could auto-recreate the database from a fresh scan.
- **Special characters in filenames**: The system MUST handle unicode filenames and special characters. Path validation (FR-010) rejects null bytes and traversal attempts but permits all other valid filesystem characters. Very long paths are limited only by the OS filesystem limit.

## Requirements

### Functional Requirements

- **FR-001**: System MUST recursively scan a configurable root directory and discover all supported image files (JPEG, PNG, GIF, BMP, TIFF, WebP).
- **FR-002**: System MUST compute a stable unique identifier for each image based on the MD5 hash of its relative file path.
- **FR-003**: System MUST extract and store image dimensions and file modification dates during scanning.
- **FR-004**: System MUST persist image metadata in a SQLite database with a schema including: image ID, relative path, width, height, file size, and modification timestamp.
- **FR-005**: System MUST expose a paginated image list endpoint that supports sorting by date, file size, and filename, and filtering by filename search.
- **FR-006**: System MUST expose a single-thumbnail endpoint that returns a JPEG thumbnail for a given image ID, generating it on-the-fly if not cached.
- **FR-007**: System MUST expose a batch thumbnail endpoint accepting a list of image IDs via POST and returning base64-encoded JPEG thumbnails.
- **FR-008**: System MUST use a bounded worker pool (Dispatcher pattern) for thumbnail generation to prevent CPU saturation under concurrent load.
- **FR-009**: System MUST cache generated thumbnails to avoid redundant image processing on repeated requests.
- **FR-010**: System MUST validate all user-supplied paths to prevent directory traversal attacks, per Constitution Principle IV.
- **FR-011**: System MUST maintain the existing API JSON contract so the current `app.js` and `index.html` frontend work without modification.
- **FR-012**: System MUST detect file additions, deletions, and modifications on subsequent scans and update the index accordingly.

### Key Entities

- **Image**: Represents a discovered image file. Attributes: ID (MD5 of relative path), relative path, absolute path, width, height, file size in bytes, modification timestamp, scan timestamp.
- **Thumbnail**: A generated JPEG preview of an Image. Attributes: image ID, binary data or file path, generation timestamp.
- **ScanResult**: Output of a directory scan pass. Attributes: total files found, new files indexed, updated files, removed files, errors encountered.

## Success Criteria

### Measurable Outcomes

- **SC-001**: Users can browse a library of 10,000 images with page load times under 2 seconds for listing and under 500ms for subsequent pages.
- **SC-002**: First-time thumbnail generation completes within 1 second per image for standard-resolution photos (up to 20MP).
- **SC-003**: Cached thumbnail retrieval completes within 50ms.
- **SC-004**: Batch thumbnail requests for 20 images complete within 3 seconds.
- **SC-005**: Initial scan of 10,000 images completes within 60 seconds.
- **SC-006**: The existing frontend (`app.js`, `index.html`) works without any modifications against the new server.
- **SC-007**: System remains responsive (serves listing requests) while background scanning is in progress.
- **SC-008**: No directory traversal attack vectors exist in the path validation layer (verified by dedicated security tests).

## Assumptions

- The existing `app.js` and `index.html` files define the API contract. The JSON response shapes, endpoint paths, and query parameter names MUST match what these files expect.
- Thumbnail dimensions default to 200x200 pixels (maintaining aspect ratio) unless the existing frontend expects a different size.
- The SQLite database file is stored alongside the server binary or in a configurable location; it is not shared across multiple server instances.
- EXIF data extraction is limited to modification date; full EXIF parsing is out of scope for the initial version.
- The server runs as a single instance; multi-instance coordination is out of scope.
- Thumbnail cache uses the filesystem (not in-memory) to survive server restarts.
