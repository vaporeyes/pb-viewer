# Tasks: pb-viewer-go

**Input**: Design documents from `/specs/001-pb-viewer-go/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/api.md

**Tests**: Each implementation task includes writing tests for the code it produces, per the Development Workflow constitution requirements. Tests are not broken out as separate tasks.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup

**Purpose**: Project initialization and dependency configuration

- [x] T001 Initialize Go module and add dependencies (`go mod init`, add `modernc.org/sqlite` and `disintegration/imaging`) in go.mod
- [x] T002 [P] Create project directory structure: cmd/server/, internal/{domain,scanner,indexer,processor,server,security}/, static/
- [x] T003 [P] Create placeholder static/index.html and static/app.js (to be replaced with actual frontend files)

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core types, SQLite storage, and path security that ALL user stories depend on

**CRITICAL**: No user story work can begin until this phase is complete

- [x] T004 Define domain types and interfaces in internal/domain/types.go: Image struct, ScanResult struct, Store interface (UpsertImage, DeleteImage, ListImages, GetImage), Scanner interface, Processor interface
- [x] T005 Implement SQLite schema creation and connection setup in internal/indexer/schema.go: CREATE TABLE images with all columns/indexes, WAL mode pragma, busy_timeout, connection pool config
- [x] T006 Implement SQLite CRUD operations in internal/indexer/indexer.go: UpsertImage, DeleteImage, GetImage, ListImages with pagination/sort/search query building
- [x] T007 [P] Implement path validation in internal/security/path.go: ValidatePath function with filepath.Clean, EvalSymlinks, HasPrefix, null byte rejection, and ".." early-exit

**Checkpoint**: Foundation ready - domain types defined, SQLite operational, path security in place

---

## Phase 3: User Story 1 - Browse Image Library (Priority: P1)

**Goal**: Users can browse a paginated, sortable, searchable list of images via the web UI

**Independent Test**: Start server with populated DB, call GET /api/images with various page/sort/search params, verify JSON response matches contracts/api.md

### Implementation for User Story 1

- [x] T008 [US1] Implement GET /api/images handler in internal/server/handlers.go: parse query params (page, per_page, sort, order, search), call indexer.ListImages, return JSON per contracts/api.md
- [x] T009 [US1] Implement CORS middleware in internal/server/middleware.go: Access-Control-Allow-Origin, Methods, Headers per contracts/api.md
- [x] T010 [P] [US1] Implement request logging middleware in internal/server/middleware.go: slog-based structured logging with method, path, status, duration
- [x] T011 [US1] Implement HTTP mux and server lifecycle in internal/server/server.go: Go 1.22 ServeMux routing, static file server for index.html/app.js, graceful shutdown on SIGINT/SIGTERM
- [x] T012 [US1] Wire entry point in cmd/server/main.go: flag parsing (--root, --port, --db, --cache, --workers, --static), initialize indexer, create server, start listening

**Checkpoint**: User Story 1 functional - GET /api/images returns paginated results, static files served, frontend loads

---

## Phase 4: User Story 2 - View Thumbnails (Priority: P1)

**Goal**: Users see JPEG thumbnail previews via single and batch endpoints, with filesystem caching and bounded concurrency

**Independent Test**: Insert test image into DB, call GET /api/thumbnail/{id}, verify JPEG returned; call POST /api/thumbnails/batch with multiple IDs, verify base64 responses; call same thumbnail twice, verify second is faster (cached)

### Implementation for User Story 2

- [x] T013 [US2] Implement sync.Pool buffer management in internal/processor/pool.go: pooled *bytes.Buffer for JPEG encode output, reset before return
- [x] T014 [US2] Implement thumbnail generation in internal/processor/processor.go: decode image with image.Decode, resize with imaging.Resize (Lanczos, 200px max), encode JPEG to pooled buffer, write to cache dir as {id}.jpg
- [x] T015 [US2] Implement worker pool dispatcher in internal/processor/dispatcher.go: channel-based semaphore sized to runtime.GOMAXPROCS(0), Submit(ctx, job) with context cancellation, configurable worker count via env var
- [x] T016 [US2] Implement GET /api/thumbnail/{id} handler in internal/server/handlers.go: validate ID format, check cache hit, generate via dispatcher on miss, serve image/jpeg with path validation
- [x] T017 [US2] Implement POST /api/thumbnails/batch handler in internal/server/handlers.go: parse JSON body with ids array (max 50), fan-out to dispatcher, collect results as base64-encoded map, return per contracts/api.md
- [x] T018 [US2] Wire processor and dispatcher into cmd/server/main.go: initialize processor with cache dir, create dispatcher with worker count, pass to server handlers

**Checkpoint**: User Stories 1 AND 2 both work - images browsable with thumbnails, cache operational, concurrency bounded

---

## Phase 5: User Story 3 - Automatic Library Discovery (Priority: P2)

**Goal**: Server recursively scans the image root on startup and on-demand, indexing metadata into SQLite with incremental updates

**Independent Test**: Start server pointed at a directory with known images, verify all appear in GET /api/images with correct metadata; add/remove/modify images, call GET /api/scan, verify index reflects changes

### Implementation for User Story 3

- [x] T019 [US3] Implement recursive file scanner in internal/scanner/scanner.go: filepath.WalkDir traversal, filter by supported extensions (.jpg/.jpeg/.png/.gif/.bmp/.tiff/.webp), compute MD5 of relative path for ID, extract file size and mtime
- [x] T020 [US3] Implement image dimension extraction in internal/scanner/scanner.go: use image.DecodeConfig for header-only dimension reading, handle corrupt/unreadable files gracefully with error logging
- [x] T021 [US3] Implement scan orchestrator in internal/scanner/scanner.go: compare discovered files against DB state, INSERT new, UPDATE modified (mtime changed), DELETE missing, delete orphaned cached thumbnails, return ScanResult
- [x] T022 [US3] Implement GET /api/scan handler in internal/server/handlers.go: trigger background rescan goroutine, return {"status": "started"}, prevent concurrent scans
- [x] T023 [US3] Wire scanner into cmd/server/main.go: run initial scan in background goroutine on startup, connect /api/scan endpoint to scan orchestrator

**Checkpoint**: All user stories functional - images auto-discovered, browsable, with thumbnails

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Optimizations, deployment, and hardening that affect multiple user stories

- [x] T024 [P] Add ETag and Cache-Control headers for thumbnail responses in internal/server/handlers.go
- [x] T025 [P] Add security headers middleware in internal/server/middleware.go: X-Content-Type-Options nosniff, X-Frame-Options DENY
- [x] T026 [P] Write Dockerfile: multi-stage build, CGO_ENABLED=0, scratch base image, copy binary and static assets
- [ ] T027 [P] ~~Add progressive JPEG encoding support~~ DEFERRED: No pure-Go progressive JPEG encoder exists. Constitution V (Portability) requires CGO_ENABLED=0 default. Revisit when stdlib or pure-Go library adds support. See: https://github.com/golang/go/issues/3976
- [x] T028 Optimize batch thumbnail handler in internal/server/handlers.go: parallel fan-out with bounded concurrency, early return on context cancellation
- [x] T029 Add benchmark tests for thumbnail resize hot path in internal/processor/processor_test.go
- [x] T030 [P] Verify WASM build target compiles for core pipeline: `GOOS=js GOARCH=wasm go build ./internal/processor/...` per Constitution V portability requirement
- [x] T031 [P] Set up CI pipeline: go vet, staticcheck, go test -race on every push, per Constitution Build Constraints

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Story 1 (Phase 3)**: Depends on Foundational (T004-T007)
- **User Story 2 (Phase 4)**: Depends on Foundational (T004-T007). Can run in parallel with US1 since they touch different files, but US2 handlers extend the same handlers.go file started in US1
- **User Story 3 (Phase 5)**: Depends on Foundational (T004-T007). Can run in parallel with US1/US2 for scanner code, but wiring in main.go depends on US1 (T012)
- **Polish (Phase 6)**: Depends on all user stories being complete

### Within Each User Story

- Models/types before services
- Services before handlers
- Handlers before wiring in main.go
- Core implementation before integration

### Parallel Opportunities

- T002 and T003 (setup phase) can run in parallel
- T007 (path security) can run in parallel with T005-T006 (indexer)
- T010 (logging middleware) can run in parallel with T008-T009 (handler + CORS)
- T013, T014, T015 (processor internals) are sequential but independent from US1 handler work
- All Phase 6 [P] tasks can run in parallel

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (T004-T007)
3. Complete Phase 3: User Story 1 (T008-T012)
4. **STOP and VALIDATE**: Manually insert test rows into SQLite, verify GET /api/images returns correct JSON
5. Server is usable for listing (no thumbnails, no scanning yet)

### Incremental Delivery

1. Setup + Foundational -> Foundation ready
2. Add User Story 1 -> Browsable image list (MVP)
3. Add User Story 2 -> Thumbnails with caching and bounded concurrency
4. Add User Story 3 -> Automatic scanning populates the index
5. Add Polish -> Production-ready with Docker, caching headers, benchmarks

### Recommended Execution Order

With a single developer, execute sequentially by priority:

1. Phase 1 (Setup): T001-T003
2. Phase 2 (Foundational): T004-T007
3. Phase 3 (US1 - Browse): T008-T012
4. Phase 4 (US2 - Thumbnails): T013-T018
5. Phase 5 (US3 - Scanning): T019-T023
6. Phase 6 (Polish): T024-T031

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Commit after each task or logical group
- Stop at any checkpoint to validate story independently
- Static files (index.html, app.js) are placeholders until the original frontend is provided
