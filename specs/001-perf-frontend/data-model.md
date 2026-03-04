# Data Model: High-Performance Image Viewer Frontend

**Date**: 2026-03-04

## Entities

### ImageRecord

Represents a single image as returned by the Go backend API.

| Field | Type | Source |
|-------|------|--------|
| id | string (32-char MD5) | `GET /api/images` |
| title | string | `filename` from API |
| thumbnail | string (URL) | `/api/thumbnail/{id}` |
| full | string (URL) | `/api/image/{id}` |
| date | string (RFC3339) | `modified` from API |
| size | number (bytes) | `size` from API |
| width | number (px) | `width` from API |
| height | number (px) | `height` from API |

### ThumbnailCacheEntry (IndexedDB)

Stored in IndexedDB `thumbnail-cache` object store.

| Field | Type | Purpose |
|-------|------|---------|
| id | string (32-char, primary key) | Image ID from backend |
| blob | Blob | JPEG thumbnail data |
| accessedAt | number (timestamp ms) | LRU eviction ordering |

### WorkerMessage (Main <-> Worker protocol)

Messages passed between main thread and decode Worker.

**Main -> Worker**:
```
{ type: "decode", requestId: string, thumbnails: { [id]: base64String } }
```

**Worker -> Main**:
```
{ type: "decoded", requestId: string, results: { [id]: Blob } }
```

### ViewerState

Internal state for the Viewer component.

| Field | Type | Purpose |
|-------|------|---------|
| currentIndex | number | Index in images array |
| isOpen | boolean | Viewer visibility |
| osdInstance | OpenSeadragon.Viewer | null | OSD handle |

### ScrollerState

Internal state for the VirtualScroller.

| Field | Type | Purpose |
|-------|------|---------|
| items | ImageRecord[] | Full dataset |
| columnsPerRow | number | Computed from viewport width |
| cellSize | number | Current zoom level (px) |
| gap | number | Spacing between cells (px) |
| visibleStart | number | First visible item index |
| visibleEnd | number | Last visible item index |
| pool | HTMLElement[] | Recycled DOM nodes |
