# API Contract: Frontend <-> Go Backend

**Branch**: `003-perf-frontend` | **Date**: 2026-03-05

## Endpoints

### GET /api/images

List images with pagination, sorting, and search.

**Request**:
```
GET /api/images?page=1&per_page=50&sort=name&order=asc&search=
```

| Param    | Type   | Default | Values                    |
|----------|--------|---------|---------------------------|
| page     | int    | 1       | >= 1                      |
| per_page | int    | 50      | >= 1                      |
| sort     | string | "name"  | "name", "date", "size"    |
| order    | string | "asc"   | "asc", "desc"             |
| search   | string | ""      | Free text                 |

**Response** (200):
```json
{
  "images": [
    {
      "id": "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
      "path": "photos/2024/sunset.jpg",
      "filename": "sunset.jpg",
      "width": 4032,
      "height": 3024,
      "size": 3456789,
      "modified": "2024-06-15T10:30:00Z"
    }
  ],
  "total": 12345,
  "page": 1,
  "per_page": 50,
  "pages": 247
}
```

### POST /api/thumbnails/batch

Fetch multiple thumbnails as base64-encoded strings.

**Request**:
```json
{
  "ids": ["a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4", "..."]
}
```

- Maximum 50 IDs per request
- Each ID must be exactly 32 hex characters

**Response** (200):
```json
{
  "thumbnails": {
    "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4": "/9j/4AAQSkZJRg..."
  },
  "errors": {
    "invalid_id_here": "invalid image id"
  }
}
```

- `thumbnails`: map of ID -> base64-encoded JPEG string
- `errors`: map of ID -> error message string
- Both maps are always present (may be empty objects)

### GET /api/thumbnail/{id}

Fetch a single thumbnail as binary JPEG.

**Request**:
```
GET /api/thumbnail/a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4
```

**Response** (200):
- Content-Type: `image/jpeg`
- Cache-Control: `public, max-age=86400`
- ETag: `"<md5hex>"`
- Body: raw JPEG bytes

**Response** (304): Not Modified (when `If-None-Match` matches ETag)

**Response** (400/404): `{"error": "message"}`

### GET /api/scan

Trigger a background rescan of the image root directory.

**Response** (200):
```json
{
  "status": "started"
}
```

## Frontend Usage Patterns

1. **Initial load**: `GET /api/images?page=1&per_page=50&sort=name&order=asc`
2. **Batch thumbnails**: POST batch with IDs from the page response
3. **Infinite scroll**: Increment page, fetch next batch
4. **Sort change**: Reset to page 1 with new sort/order params
5. **Viewer full image**: Use `path` field to construct full image URL (served by static file server at `/{path}`)
6. **Service Worker cache**: Intercept `GET /api/thumbnail/{id}` requests for stale-while-revalidate caching
