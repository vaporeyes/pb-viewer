# Implementation Plan: pb-viewer-go

**Branch**: `001-pb-viewer-go` | **Date**: 2026-03-03 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `/specs/001-pb-viewer-go/spec.md`

## Summary

Build a Go-based image server that recursively scans a directory tree,
indexes image metadata in SQLite, and serves a paginated listing API with
on-the-fly thumbnail generation. The server replaces a prior Python
implementation and MUST maintain frontend API compatibility with the
existing `app.js` and `index.html`.

## Technical Context

**Language/Version**: Go 1.22+
**Primary Dependencies**: `modernc.org/sqlite` (pure-Go SQLite), `disintegration/imaging` (resize), `net/http` (stdlib router)
**Storage**: SQLite with WAL mode (via `modernc.org/sqlite`, CGO_ENABLED=0)
**Testing**: `go test`, `testing.B` for benchmarks, `-race` for race detection
**Target Platform**: Linux server, macOS dev, Docker (scratch/distroless), WASM (core pipeline)
**Project Type**: Web service (single binary)
**Performance Goals**: 10k image index in <60s, thumbnail gen <1s, cached retrieval <50ms, listing <2s
**Constraints**: CGO_ENABLED=0 default, pure Go image decoders, bounded worker pool
**Scale/Scope**: 10k-50k images, single instance, single user or small team

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status | Evidence |
|-----------|--------|----------|
| I. Non-Blocking Performance | PASS | Worker pool dispatcher for thumbnails (FR-008). SQLite on dedicated connection pool. Context propagation via stdlib `net/http`. |
| II. Memory Discipline | PASS | `sync.Pool` for image decode/resize buffers. Thumbnail cache on filesystem (bounded by disk, not memory). No unbounded in-memory caches. |
| III. Decoupled Architecture | PASS | Three packages: `scanner/`, `indexer/`, `processor/`. Communicate via interfaces in `domain/`. No cross-imports. |
| IV. Path Security | PASS | `validate_path()` in `internal/security/path.go` with `filepath.Clean` + `EvalSymlinks` + `HasPrefix`. Test suite for traversal, null bytes, symlink escape. (FR-010) |
| V. Portability | PASS | `modernc.org/sqlite` (pure Go), `disintegration/imaging` (pure Go), stdlib `image/*`. Default build: `CGO_ENABLED=0`. |
| Build Constraints | PASS | Multi-stage Dockerfile with `CGO_ENABLED=0`. `go.mod` with pinned versions. CI runs `go vet`, `staticcheck`, `-race`. |
| Development Workflow | PASS | Benchmark tests for resize/decode hot paths. `log/slog` for structured logging. `fmt.Errorf("...: %w")` error wrapping. |

No violations. No complexity tracking entries needed.

## Project Structure

### Documentation (this feature)

```text
specs/001-pb-viewer-go/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── api.md
└── checklists/
    └── requirements.md
```

### Source Code (repository root)

```text
cmd/
└── server/
    └── main.go              # Entry point, flag parsing, wiring

internal/
├── domain/
│   └── types.go             # Image, ScanResult, interfaces
├── scanner/
│   └── scanner.go           # Recursive file walker
├── indexer/
│   ├── indexer.go           # SQLite read/write operations
│   └── schema.go            # DDL and migrations
├── processor/
│   ├── processor.go         # Thumbnail generation
│   ├── dispatcher.go        # Worker pool / job queue
│   └── pool.go              # sync.Pool buffer management
├── server/
│   ├── server.go            # HTTP mux, middleware, lifecycle
│   ├── handlers.go          # API endpoint handlers
│   └── middleware.go        # CORS, logging, security headers
└── security/
    └── path.go              # Path validation (Constitution IV)

static/
├── index.html               # Frontend (existing, unmodified)
└── app.js                   # Frontend (existing, unmodified)

Dockerfile
go.mod
go.sum
```

**Structure Decision**: Single-project layout. Go `internal/` package
convention enforces encapsulation. Domain interfaces in `internal/domain/`
ensure subsystems depend only on shared types, satisfying Constitution
Principle III.

## Implementation Phases

### Phase 1: Storage

1. Initialize Go module (`go mod init`)
2. Add `modernc.org/sqlite` dependency
3. Implement `internal/domain/types.go` with Image struct and Store interface
4. Implement `internal/indexer/schema.go` with DDL (CREATE TABLE, indexes, pragmas)
5. Implement `internal/indexer/indexer.go` with CRUD operations:
   - `UpsertImage(ctx, Image) error`
   - `DeleteImage(ctx, id) error`
   - `ListImages(ctx, ListParams) ([]Image, int, error)` (paginated, sorted, filtered)
   - `GetImage(ctx, id) (Image, error)`
6. Write tests for indexer (in-memory SQLite)
7. Verify: WAL mode enabled, indexes created, pagination correct

### Phase 2: Scanning

1. Implement `internal/scanner/scanner.go`:
   - `Scan(ctx, rootDir) (<-chan FileInfo, error)` returns channel of discovered files
   - Uses `filepath.WalkDir` for recursive traversal
   - Filters by supported extensions (.jpg, .jpeg, .png, .gif, .bmp, .tiff, .webp)
   - Computes MD5 of relative path for stable ID
2. Decode image dimensions using `image.DecodeConfig` (header-only, fast)
3. Implement scan orchestrator that compares discovered files against DB:
   - New files: INSERT
   - Modified files (mtime changed): UPDATE
   - Missing files: DELETE
4. Run scanner in a background goroutine on startup
5. Write tests with temp directory fixtures
6. Verify: 500 images in nested dirs scanned and indexed correctly

### Phase 3: Processing

1. Implement `internal/processor/pool.go`:
   - `sync.Pool` for `*bytes.Buffer` (encode output)
   - `sync.Pool` for `*image.NRGBA` (decode workspace) if feasible
   - Reset buffers before pool return
2. Implement `internal/processor/processor.go`:
   - `GenerateThumbnail(ctx, imagePath) ([]byte, error)`
   - Decode with `image.Decode`, resize with `imaging.Resize` (Lanczos)
   - Encode to JPEG using pooled buffer
   - Write to cache directory: `{cache_dir}/{id}.jpg`
3. Implement `internal/processor/dispatcher.go`:
   - Channel-based semaphore sized to `runtime.GOMAXPROCS(0)`
   - `Submit(ctx, job) (result, error)` blocks until worker available
   - Context cancellation kills in-flight work
4. Implement `internal/security/path.go`:
   - `ValidatePath(root, userPath) (string, error)`
   - Reject `..`, null bytes, then `filepath.Clean` + `EvalSymlinks` + `HasPrefix`
   - Comprehensive test suite (traversal, symlinks, unicode, URL-encoded)
5. Write benchmarks for resize hot path
6. Verify: thumbnail generated, cached, re-served from cache

### Phase 4: Server

1. Implement `internal/server/middleware.go`:
   - CORS middleware (configurable origin)
   - Request logging middleware (slog)
   - Security headers (X-Content-Type-Options, etc.)
2. Implement `internal/server/handlers.go`:
   - `GET /api/images` -> ListImages with query param parsing
   - `GET /api/thumbnail/{id}` -> serve cached or generate via dispatcher
   - `POST /api/thumbnails/batch` -> fan-out to dispatcher, collect base64
   - `GET /api/scan` -> trigger background rescan
3. Implement `internal/server/server.go`:
   - Wire mux with Go 1.22 routing patterns
   - Static file server for `index.html` and `app.js`
   - Graceful shutdown on SIGINT/SIGTERM
4. Implement `cmd/server/main.go`:
   - Flag parsing (root, port, db, cache, workers, static)
   - Wire indexer, scanner, processor, server
   - Start background scan, then listen
5. Write integration tests (httptest)
6. Verify: all endpoints return correct JSON shapes per contracts/api.md

### Phase 5: Optimizations

1. Progressive JPEG encoding via `progjpeg` (behind build tag or config flag)
2. Batch thumbnail aggregation optimization:
   - Parallel fan-out with bounded concurrency
   - Early return on context cancellation
3. Add `ETag` / `If-None-Match` headers for cached thumbnails
4. Add `Cache-Control` headers for thumbnail responses
5. Write Dockerfile (multi-stage, scratch base, CGO_ENABLED=0)
6. Verify: progressive JPEG renders correctly, batch perf within SC-004

## Complexity Tracking

No Constitution violations. No complexity justifications needed.
