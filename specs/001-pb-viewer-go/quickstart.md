# Quickstart: pb-viewer-go

## Prerequisites

- Go 1.22+ installed
- An image directory with JPEG/PNG/GIF/BMP/TIFF/WebP files

## Build

```bash
CGO_ENABLED=0 go build -o pb-viewer ./cmd/server
```

## Run

```bash
# Minimum: point at an image directory
./pb-viewer --root /path/to/images

# With all options
./pb-viewer \
  --root /path/to/images \
  --port 8080 \
  --db ./metadata.db \
  --cache ./thumbcache \
  --workers 4 \
  --static ./static
```

## Configuration

| Flag | Env Var | Default | Description |
|------|---------|---------|-------------|
| --root | IMAGE_ROOT | (required) | Image directory to scan |
| --port | PORT | 8080 | HTTP listen port |
| --db | DB_PATH | ./metadata.db | SQLite database path |
| --cache | CACHE_DIR | ./thumbcache | Thumbnail cache directory |
| --workers | WORKER_COUNT | GOMAXPROCS | Thumbnail worker pool size |
| --static | STATIC_DIR | ./static | Static assets directory |

## Verify

```bash
# Start server
./pb-viewer --root ~/Pictures

# In another terminal:
# List images
curl http://localhost:8080/api/images?page=1&per_page=10

# Get a thumbnail (use an ID from the list response)
curl http://localhost:8080/api/thumbnail/{id} --output thumb.jpg

# Batch thumbnails
curl -X POST http://localhost:8080/api/thumbnails/batch \
  -H 'Content-Type: application/json' \
  -d '{"ids": ["id1", "id2"]}'

# Trigger rescan
curl http://localhost:8080/api/scan
```

## Docker

```bash
docker build -t pb-viewer .
docker run -v /path/to/images:/images -p 8080:8080 pb-viewer --root /images
```

## Development

```bash
# Run tests
go test ./...

# Run with race detector
go test -race ./...

# Run benchmarks
go test -bench=. ./internal/processor/
```
