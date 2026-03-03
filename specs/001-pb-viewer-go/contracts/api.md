# API Contract: pb-viewer-go

**Date**: 2026-03-03
**Branch**: `001-pb-viewer-go`

## Base URL

`http://{host}:{port}`

Default port: `8080` (configurable via `PORT` env var).

## Endpoints

### GET /api/images

Paginated image list with search and sort.

**Query Parameters**:

| Param | Type | Default | Description |
|-------|------|---------|-------------|
| page | int | 1 | Page number (1-indexed) |
| per_page | int | 50 | Items per page (max 200) |
| sort | string | "name" | Sort field: "name", "date", "size" |
| order | string | "asc" | Sort direction: "asc", "desc" |
| search | string | "" | Filename substring filter (case-insensitive) |

**Response** `200 OK`:

```json
{
  "images": [
    {
      "id": "a1b2c3d4e5f6...",
      "filename": "photo.jpg",
      "path": "vacation/photo.jpg",
      "width": 4032,
      "height": 3024,
      "size": 3145728,
      "modified": "2025-12-15T10:30:00Z"
    }
  ],
  "total": 10432,
  "page": 1,
  "per_page": 50,
  "pages": 209
}
```

---

### GET /api/thumbnail/{id}

Single thumbnail by image ID.

**Path Parameters**:

| Param | Type | Description |
|-------|------|-------------|
| id | string | MD5 hex image ID (32 chars) |

**Response** `200 OK`:
- Content-Type: `image/jpeg`
- Body: raw JPEG binary

**Response** `404 Not Found`:
```json
{"error": "image not found"}
```

---

### POST /api/thumbnails/batch

Batch thumbnail retrieval returning base64-encoded JPEGs.

**Request Body** `application/json`:

```json
{
  "ids": ["a1b2c3d4e5f6...", "b2c3d4e5f6a1..."]
}
```

**Constraints**: Maximum 50 IDs per request.

**Response** `200 OK`:

```json
{
  "thumbnails": {
    "a1b2c3d4e5f6...": "/9j/4AAQSkZJRg...",
    "b2c3d4e5f6a1...": "/9j/4AAQSkZJRg..."
  },
  "errors": {
    "c3d4e5f6a1b2...": "image not found"
  }
}
```

---

### GET /api/scan

Trigger a rescan of the image root directory.

**Response** `200 OK`:

```json
{
  "status": "started"
}
```

Note: Scan runs asynchronously. Results are reflected in subsequent
`/api/images` responses.

---

### Static Assets

| Path | Description |
|------|-------------|
| GET / | Serves `index.html` |
| GET /app.js | Serves `app.js` |
| GET /{static files} | Serves from configured static directory |

## Error Responses

All error responses use this shape:

```json
{
  "error": "human-readable error message"
}
```

HTTP status codes:
- `400` - Bad request (invalid parameters, malformed JSON)
- `404` - Resource not found
- `500` - Internal server error

## Headers

**Response headers** (all endpoints):
- `Content-Type`: `application/json` or `image/jpeg`
- `Access-Control-Allow-Origin`: `*` (configurable)
- `Access-Control-Allow-Methods`: `GET, POST, OPTIONS`
- `Access-Control-Allow-Headers`: `Content-Type`

**Note**: These contracts are inferred from the spec requirements. If the
original `app.js` frontend is provided, field names and response shapes
MUST be verified against actual frontend expectations and adjusted
accordingly.
