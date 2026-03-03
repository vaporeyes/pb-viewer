# Data Model: pb-viewer-go

**Date**: 2026-03-03
**Branch**: `001-pb-viewer-go`

## Entities

### Image

Represents a discovered image file on disk.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| id | TEXT | PRIMARY KEY | MD5 hex of relative path |
| relative_path | TEXT | NOT NULL, UNIQUE | Path relative to image root |
| filename | TEXT | NOT NULL | Base filename for search |
| width | INTEGER | NOT NULL | Pixels |
| height | INTEGER | NOT NULL | Pixels |
| file_size | INTEGER | NOT NULL | Bytes |
| modified_at | TEXT | NOT NULL | ISO 8601 UTC timestamp |
| scanned_at | TEXT | NOT NULL | ISO 8601 UTC, last scan time |

**Indexes**:
- `idx_images_filename` on `filename` (for search)
- `idx_images_modified_at` on `modified_at` (for sort by date)
- `idx_images_file_size` on `file_size` (for sort by size)

### Thumbnail (filesystem, not in DB)

Generated JPEG preview cached on disk.

| Attribute | Description |
|-----------|-------------|
| Storage path | `{cache_dir}/{image_id}.jpg` |
| Format | JPEG, baseline (progressive in Phase 5) |
| Max dimension | 200px (longest side, aspect ratio preserved) |
| Freshness | Invalidated when image `modified_at` changes |

### ScanResult (in-memory, not persisted)

Output of a single directory scan pass.

| Field | Type | Notes |
|-------|------|-------|
| total_found | int | Files matching supported extensions |
| new_indexed | int | Files added to DB this scan |
| updated | int | Files with changed modification time |
| removed | int | DB entries with no matching file on disk |
| errors | []error | Per-file errors (corrupt, unreadable) |
| duration | time.Duration | Wall-clock scan time |

## SQLite Schema

```sql
CREATE TABLE IF NOT EXISTS images (
    id TEXT PRIMARY KEY,
    relative_path TEXT NOT NULL UNIQUE,
    filename TEXT NOT NULL,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    file_size INTEGER NOT NULL,
    modified_at TEXT NOT NULL,
    scanned_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_images_filename ON images(filename);
CREATE INDEX IF NOT EXISTS idx_images_modified_at ON images(modified_at);
CREATE INDEX IF NOT EXISTS idx_images_file_size ON images(file_size);
```

**Connection pragmas** (applied on every connection open):
```sql
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
PRAGMA synchronous = NORMAL;
```

## State Transitions

### Image lifecycle

```
File discovered on disk
  -> MD5(relative_path) computed
  -> Dimensions decoded from image header
  -> INSERT into images table (scanned_at = now)

File modified (mtime changed)
  -> Re-decode dimensions
  -> UPDATE images SET width, height, file_size, modified_at, scanned_at

File deleted from disk
  -> DELETE FROM images WHERE id = ?
  -> Delete cached thumbnail if exists

Thumbnail requested
  -> Check cache: {cache_dir}/{id}.jpg exists and image not re-modified
  -> Cache miss: decode full image, resize, encode JPEG, write to cache
  -> Serve from cache
```

## Validation Rules

- `id` MUST be exactly 32 hex characters (MD5 output)
- `relative_path` MUST NOT contain `..` segments or null bytes
- `width` and `height` MUST be > 0
- `file_size` MUST be > 0
- `modified_at` and `scanned_at` MUST be valid ISO 8601 strings
- `filename` is derived from `relative_path` (base name only)
