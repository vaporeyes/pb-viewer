<!--
Sync Impact Report
==================
Version change: 0.0.0 (initial template) -> 1.0.0
Modified principles: N/A (initial creation)
Added sections:
  - Principle I: Non-Blocking Performance
  - Principle II: Memory Discipline
  - Principle III: Decoupled Architecture
  - Principle IV: Path Security
  - Principle V: Portability
  - Section: Build and Deployment Constraints
  - Section: Development Workflow
  - Governance rules
Templates requiring updates:
  - .specify/templates/plan-template.md: OK (no changes needed, Constitution Check
    section is dynamically filled from this file)
  - .specify/templates/spec-template.md: OK (no changes needed)
  - .specify/templates/tasks-template.md: OK (no changes needed)
Follow-up TODOs: None
-->

# WebViewer Constitution

## Core Principles

### I. Non-Blocking Performance

All I/O operations MUST be non-blocking. Image decoding MUST use bounded
worker pools sized to available CPU cores. HTTP request handling MUST NOT
block on filesystem or database operations.

Rationale: A single blocked goroutine in the request path degrades
throughput for all clients. Worker pools prevent unbounded goroutine
creation during burst traffic.

Rules:
- File reads use `io.Reader` streams; never load full files into memory
  before processing begins.
- SQLite queries run on a dedicated connection pool, separate from
  request-serving goroutines.
- Worker pool size MUST be configurable via environment variable with a
  sensible default (`GOMAXPROCS`).
- Context cancellation MUST propagate through the entire request chain.

### II. Memory Discipline

All frequently allocated buffers MUST use `sync.Pool` to reduce GC
pressure. Tile fragments, decoded image buffers, and HTTP response
buffers are primary candidates.

Rationale: Image servers allocate and discard large byte slices at high
rates. Without pooling, GC pauses degrade tail latency.

Rules:
- `sync.Pool` MUST be used for image decode buffers and tile output
  buffers.
- Pooled buffers MUST be reset (zeroed or truncated) before return to
  the pool.
- Allocations in the hot path (request handling, tile generation) MUST
  be profiled; new allocations require justification.
- No global caches without bounded size and eviction policy.

### III. Decoupled Architecture

The system MUST be composed of three independent subsystems: File
Scanner, Metadata Indexer (SQLite), and Image Processor. Each subsystem
MUST be independently testable and replaceable.

Rationale: Tight coupling between scanning, indexing, and processing
creates cascading failures and prevents independent scaling or testing.

Rules:
- Subsystems communicate through well-defined Go interfaces, never
  concrete types.
- The File Scanner produces file paths and metadata; it MUST NOT import
  image processing packages.
- The Metadata Indexer owns all SQLite access; no other subsystem may
  open or query the database directly.
- The Image Processor accepts image paths and parameters; it MUST NOT
  perform filesystem scanning or database queries.
- Dependency direction: Scanner -> Indexer -> Processor is forbidden.
  Each depends only on shared interface definitions.

### IV. Path Security

All user-supplied file paths MUST be validated to prevent directory
traversal attacks. Validation MUST canonicalize paths and verify they
resolve within the configured image root directory.

Rationale: Image servers accept path input from HTTP requests. Without
strict validation, attackers can read arbitrary files from the host.

Rules:
- Path validation MUST: (1) call `filepath.Clean`, (2) resolve symlinks
  with `filepath.EvalSymlinks`, (3) confirm the resolved path starts
  with the canonical image root via `strings.HasPrefix`.
- Path validation MUST reject paths containing `..` segments before
  cleaning, as an early-exit defense.
- Null bytes in paths MUST be rejected.
- Path validation logic MUST live in a single, dedicated function with
  comprehensive test coverage (including symlink escape, null bytes,
  URL-encoded traversal, and unicode normalization attacks).
- No path from user input may reach `os.Open` or equivalent without
  passing through this validation function.

### V. Portability

Image decoding MUST prefer pure Go implementations to enable
zero-external-dependency builds for WASM and minimal Docker images.
CGo-dependent libraries are permitted only behind build tags.

Rationale: CGo breaks cross-compilation, increases Docker image size,
and is incompatible with WASM targets. Pure Go ensures the widest
deployment surface.

Rules:
- Standard library `image/*` packages are the default decoders.
- Third-party pure Go decoders (e.g., for TIFF, WebP) are acceptable
  when the standard library lacks support.
- CGo-based decoders (e.g., libvips bindings) MUST be gated behind a
  build tag (e.g., `//go:build cgo_imaging`).
- The default `go build` (no tags) MUST produce a working binary with
  no CGo dependencies.
- Dockerfile MUST use multi-stage build with `CGO_ENABLED=0` as default.

## Build and Deployment Constraints

- The project MUST compile with `CGO_ENABLED=0` by default.
- Docker images MUST be based on `scratch` or `distroless` unless CGo
  build tags are explicitly enabled.
- WASM build target (`GOOS=js GOARCH=wasm`) MUST remain functional for
  the core image processing pipeline.
- All dependencies MUST be tracked in `go.mod` with pinned versions.
- CI MUST run `go vet`, `staticcheck`, and race-detector tests
  (`-race`) on every commit.

## Development Workflow

- Tests MUST pass before any merge to `main`.
- Benchmark tests MUST exist for the image decode and tile generation
  hot paths. Performance regressions require justification.
- Structured logging (`log/slog`) MUST be used; no `fmt.Println` in
  production code.
- Error values MUST wrap context using `fmt.Errorf("...: %w", err)`;
  sentinel errors are preferred over string matching.

## Governance

This constitution is the authoritative source of architectural and
engineering standards for the WebViewer project. All code changes MUST
comply with these principles. Violations require explicit justification
in the PR description referencing the specific principle being exempted.

Amendment procedure:
1. Propose change as a PR modifying this file.
2. Include rationale for the change and impact analysis.
3. Update dependent templates if principle names or constraints change.
4. Version bump follows semver: MAJOR for principle removal/redefinition,
   MINOR for new principles or material expansion, PATCH for wording
   clarifications.

**Version**: 1.0.0 | **Ratified**: 2026-03-03 | **Last Amended**: 2026-03-03
