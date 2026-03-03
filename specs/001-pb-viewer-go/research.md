# Research: pb-viewer-go

**Date**: 2026-03-03
**Branch**: `001-pb-viewer-go`

## R1: SQLite Driver (CGO_ENABLED=0)

**Decision**: Use `modernc.org/sqlite` as the pure-Go SQLite driver.

**Rationale**: It is the most widely adopted pure-Go SQLite driver, supports
`database/sql`, and enables WAL mode via `PRAGMA journal_mode=WAL`. It is a
C-to-Go transpilation of upstream SQLite, so it tracks upstream releases.

**Alternatives considered**:
- `mattn/go-sqlite3`: Best performance but requires CGO. Violates
  Constitution Principle V (Portability).
- `zombiezen.com/go/sqlite`: Faster than modernc but no `database/sql`
  support. Adds API complexity for no clear benefit at this scale.
- `glebarez/go-sqlite`: Thin wrapper over modernc. No material advantage.

**Gotchas to address**:
- Set writer connection pool to `MaxOpenConns=1` to avoid SQLITE_BUSY.
- Use `BEGIN IMMEDIATE` for write transactions.
- Always close `sql.Rows` to prevent WAL growth.
- Enable WAL and foreign keys via connection pragmas.

## R2: HTTP Router

**Decision**: Use Go 1.22+ `net/http.ServeMux` (stdlib).

**Rationale**: Go 1.22 added method-based routing (`GET /path/{param}`) and
path parameter extraction (`r.PathValue`). For 5-6 endpoints, a third-party
router adds dependency weight without benefit.

**Alternatives considered**:
- `chi`: Lightweight and stdlib-compatible, but unnecessary for this scope.
  Good fallback if endpoint count grows beyond 10.
- `echo`: Framework-level abstraction with custom context type. Adds
  framework lock-in for features we can implement in 30 lines of middleware.

**CORS**: Implement as a simple middleware function wrapping the mux (~30
lines). No external dependency needed.

**Static file serving**: Use `http.FileServer` from stdlib.

## R3: Image Resizing Library

**Decision**: Use `disintegration/imaging` with Lanczos filter.

**Rationale**: Best speed/quality balance among pure-Go resize libraries.
Actively maintained, no external dependencies, compiles with CGO_ENABLED=0.

**Alternatives considered**:
- `nfnt/resize`: High quality but slower than imaging. Less actively
  maintained.
- `golang.org/x/image/draw`: Stdlib-adjacent but slower CatmullRom
  implementation for this use case.

**Performance estimate**: Resizing a 20MP JPEG to 200x200 takes ~50-200ms
in pure Go depending on filter. Acceptable for on-the-fly generation with
filesystem caching.

## R4: Image Format Support

**Decision**: Use stdlib `image/jpeg` and `image/png` for core formats.
Add `golang.org/x/image/tiff` and `golang.org/x/image/webp` for extended
format support. All pure Go.

| Format | Decode | Encode | Package |
|--------|--------|--------|---------|
| JPEG | Yes | Yes (baseline) | `image/jpeg` (stdlib) |
| PNG | Yes | Yes | `image/png` (stdlib) |
| GIF | Yes | N/A | `image/gif` (stdlib) |
| BMP | Yes | N/A | `golang.org/x/image/bmp` |
| TIFF | Yes | N/A | `golang.org/x/image/tiff` |
| WebP | Yes | No | `golang.org/x/image/webp` |

**Progressive JPEG**: Available via `progjpeg` package (pure Go, BSD
licensed). Include as Phase 5 optimization, not required for MVP.

## R5: Existing Frontend Contract

**Decision**: The existing `app.js`, `index.html`, and `nginx.conf` are from
a prior Python implementation not present in this repository. The API
contract MUST be reverse-engineered from the user's description and confirmed
during implementation.

**Known endpoints from user input**:
- `GET /api/images` - paginated list with search/sort query params
- `GET /api/thumbnail/{id}` - single JPEG thumbnail
- `POST /api/thumbnails/batch` - batch base64-encoded JPEG response

**Action**: Request the original `app.js` from the user before Phase 4
(Server) to extract exact JSON shapes, query parameter names, and response
formats. If unavailable, define contracts based on spec requirements and
document deviations.

## R6: Worker Pool / Dispatcher Pattern

**Decision**: Implement a simple channel-based dispatcher. A fixed-size
buffered channel acts as a semaphore; worker goroutines pull jobs from a
queue channel.

**Rationale**: Go's goroutine + channel primitives make this straightforward.
No external library needed. Pool size defaults to `runtime.GOMAXPROCS(0)`.

**Pattern**:
- `jobs chan ThumbnailRequest` (buffered, configurable depth)
- `sem chan struct{}` (sized to worker count, limits concurrency)
- Each request acquires a semaphore slot, processes, releases
- Context cancellation propagated to cancel in-flight work
