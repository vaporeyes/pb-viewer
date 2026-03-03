package domain

import (
	"context"
	"time"
)

// Image represents a discovered image file on disk.
type Image struct {
	ID           string    `json:"id"`
	RelativePath string    `json:"path"`
	Filename     string    `json:"filename"`
	Width        int       `json:"width"`
	Height       int       `json:"height"`
	FileSize     int64     `json:"size"`
	ModifiedAt   time.Time `json:"modified"`
	ScannedAt    time.Time `json:"-"`
}

// ScanResult is the output of a single directory scan pass.
type ScanResult struct {
	TotalFound int
	NewIndexed int
	Updated    int
	Removed    int
	Errors     []error
	Duration   time.Duration
}

// ListParams controls pagination, sorting, and filtering for image queries.
type ListParams struct {
	Page    int
	PerPage int
	Sort    string // "name", "date", "size"
	Order   string // "asc", "desc"
	Search  string
}

// ListResult holds a paginated set of images.
type ListResult struct {
	Images  []Image `json:"images"`
	Total   int     `json:"total"`
	Page    int     `json:"page"`
	PerPage int     `json:"per_page"`
	Pages   int     `json:"pages"`
}

// Store provides read/write access to the image metadata index.
type Store interface {
	UpsertImage(ctx context.Context, img Image) error
	DeleteImage(ctx context.Context, id string) error
	GetImage(ctx context.Context, id string) (Image, error)
	ListImages(ctx context.Context, params ListParams) (ListResult, error)
	AllImageIDs(ctx context.Context) (map[string]time.Time, error)
	Close() error
}

// Processor generates thumbnails for images.
type Processor interface {
	GenerateThumbnail(ctx context.Context, id string, imagePath string) ([]byte, error)
	GetCachedThumbnail(id string) ([]byte, bool)
	InvalidateCache(id string)
}
