# API Contracts (Go Backend, Existing)

The frontend consumes these endpoints. They are NOT being
modified; this documents what already exists.

## GET /api/images

**Query params**: `page` (int, 1-indexed), `per_page` (int,
max 200), `sort` (name|date|size), `order` (asc|desc),
`search` (string)

**Response** (200):
```json
{
  "images": [
    {
      "id": "abc123...",
      "filename": "photo.jpg",
      "relative_path": "subdir/photo.jpg",
      "width": 4032,
      "height": 3024,
      "size": 3456789,
      "modified": "2025-12-01T10:30:00Z",
      "scanned_at": "2026-03-01T08:00:00Z"
    }
  ],
  "total": 1234,
  "page": 1,
  "per_page": 50,
  "pages": 25
}
```

## GET /api/thumbnail/{id}

**Path param**: `id` (32-char hex string)

**Response** (200): JPEG binary, `Cache-Control: public, max-age=86400`, ETag support

## GET /api/image/{id}

**Path param**: `id` (32-char hex string)

**Response** (200): Original image file via `http.ServeFile`

## POST /api/thumbnails/batch

**Request body**:
```json
{ "ids": ["abc123...", "def456..."] }
```
Max 50 IDs per request.

**Response** (200):
```json
{
  "thumbnails": { "abc123...": "<base64 JPEG>" },
  "errors": { "def456...": "image not found" }
}
```

## GET /api/scan

Triggers a background rescan of the image directory.

**Response** (200):
```json
{ "status": "started" }
```
