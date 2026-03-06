# Data Model: Performance Image Viewer Frontend

**Branch**: `003-perf-frontend` | **Date**: 2026-03-05

## Entities

### ImageRecord

Represents a single image as returned by the backend list API.

| Field      | Type   | Source              | Notes                          |
|------------|--------|---------------------|--------------------------------|
| id         | string | backend `id`        | 32-char hex MD5 hash           |
| filename   | string | backend `filename`  | Display name                   |
| path       | string | backend `path`      | Relative path from image root  |
| size       | number | backend `size`      | File size in bytes             |
| modified   | string | backend `modified`  | ISO 8601 timestamp             |
| width      | number | backend `width`     | Image width in pixels          |
| height     | number | backend `height`    | Image height in pixels         |

### Tile

A recycled DOM element representing one grid cell. Not a persistent data structure -- tiles are pooled and rebound as the user scrolls.

| Field       | Type        | Notes                                      |
|-------------|-------------|---------------------------------------------|
| element     | HTMLElement | The recycled `<div class="tile">` node      |
| imgElement  | HTMLElement | The `<img>` child within the tile           |
| imageId     | string      | ID of the currently bound ImageRecord       |
| objectUrl   | string      | Current `URL.createObjectURL` result        |
| row         | number      | Current grid row (0-based)                  |
| col         | number      | Current grid column (0-based)               |
| loaded      | boolean     | Whether the thumbnail has been decoded      |

### GridState

Application-level state for the grid view.

| Field       | Type   | Default   | URL Param | Notes                        |
|-------------|--------|-----------|-----------|------------------------------|
| sort        | string | "name"    | `sort`    | One of: name, date, size     |
| order       | string | "asc"     | `order`   | One of: asc, desc            |
| tileSize    | number | 150       | --        | Pixels, range 50-500         |
| scrollTop   | number | 0         | --        | Viewport scroll offset       |
| totalImages | number | 0         | --        | From backend `total` field   |
| loadedPages | number | 0         | --        | Pages fetched so far         |
| images      | array  | []        | --        | Flat array of ImageRecord    |

### ViewerState

State for the detail image viewer overlay.

| Field       | Type    | Default | URL Param  | Notes                      |
|-------------|---------|---------|------------|----------------------------|
| open        | boolean | false   | --         | Viewer visibility          |
| imageId     | string  | null    | `image`    | Currently viewed image ID  |
| imageIndex  | number  | -1      | --         | Index in images array      |

### CacheEntry (Service Worker)

Represents a cached thumbnail in IndexedDB.

| Field       | Type   | Notes                                 |
|-------------|--------|---------------------------------------|
| id          | string | Image ID (primary key)                |
| blob        | Blob   | Decoded thumbnail JPEG                |
| cachedAt    | number | Unix timestamp of cache write         |
| accessedAt  | number | Unix timestamp of last access (LRU)   |

## Relationships

```
GridState.images[n] -> ImageRecord
Tile.imageId -> ImageRecord.id
ViewerState.imageId -> ImageRecord.id
ViewerState.imageIndex -> GridState.images[index]
CacheEntry.id -> ImageRecord.id
```

## State Transitions

### Grid Loading
```
IDLE -> LOADING (fetch page N) -> LOADED (append to images[]) -> IDLE
                                -> ERROR (display placeholder) -> IDLE
```

### Tile Lifecycle
```
POOLED -> BOUND (assigned ImageRecord) -> LOADING (decode requested)
       -> LOADED (objectURL set on img.src) -> RECYCLED (objectURL revoked, returned to pool)
```

### Viewer
```
CLOSED -> OPENING (load full image) -> OPEN (pan/zoom active)
       -> NAVIGATING (load adjacent) -> OPEN
       -> CLOSED (cleanup, restore grid scroll)
```

## Validation Rules

- ImageRecord.id MUST be exactly 32 hex characters
- GridState.sort MUST be one of: "name", "date", "size"
- GridState.order MUST be one of: "asc", "desc"
- GridState.tileSize MUST be in range [50, 500]
- Batch request IDs MUST NOT exceed 50 per request
- Tile pool size MUST NOT exceed 200 active elements
