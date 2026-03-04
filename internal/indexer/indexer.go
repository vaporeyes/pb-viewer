package indexer

import (
	"context"
	"database/sql"
	"fmt"
	"math"
	"time"

	"github.com/jsh/pb-viewer/internal/domain"
)

const timeFormat = time.RFC3339

// SQLiteStore implements domain.Store using a SQLite database.
type SQLiteStore struct {
	db *sql.DB
}

// New creates a SQLiteStore wrapping the given database connection.
func New(db *sql.DB) *SQLiteStore {
	return &SQLiteStore{db: db}
}

func (s *SQLiteStore) Close() error {
	return s.db.Close()
}

func (s *SQLiteStore) UpsertImage(ctx context.Context, img domain.Image) error {
	const q = `
		INSERT INTO images (id, relative_path, filename, width, height, file_size, modified_at, scanned_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(id) DO UPDATE SET
			relative_path = excluded.relative_path,
			filename = excluded.filename,
			width = excluded.width,
			height = excluded.height,
			file_size = excluded.file_size,
			modified_at = excluded.modified_at,
			scanned_at = excluded.scanned_at
	`
	_, err := s.db.ExecContext(ctx, q,
		img.ID,
		img.RelativePath,
		img.Filename,
		img.Width,
		img.Height,
		img.FileSize,
		img.ModifiedAt.UTC().Format(timeFormat),
		img.ScannedAt.UTC().Format(timeFormat),
	)
	if err != nil {
		return fmt.Errorf("upsert image %s: %w", img.ID, err)
	}
	return nil
}

func (s *SQLiteStore) DeleteImage(ctx context.Context, id string) error {
	_, err := s.db.ExecContext(ctx, "DELETE FROM images WHERE id = ?", id)
	if err != nil {
		return fmt.Errorf("delete image %s: %w", id, err)
	}
	return nil
}

func (s *SQLiteStore) GetImage(ctx context.Context, id string) (domain.Image, error) {
	const q = `SELECT id, relative_path, filename, width, height, file_size, modified_at, scanned_at
		FROM images WHERE id = ?`

	var img domain.Image
	var modStr, scanStr string
	err := s.db.QueryRowContext(ctx, q, id).Scan(
		&img.ID, &img.RelativePath, &img.Filename,
		&img.Width, &img.Height, &img.FileSize,
		&modStr, &scanStr,
	)
	if err == sql.ErrNoRows {
		return domain.Image{}, fmt.Errorf("image %s not found", id)
	}
	if err != nil {
		return domain.Image{}, fmt.Errorf("get image %s: %w", id, err)
	}
	img.ModifiedAt, _ = time.Parse(timeFormat, modStr)
	img.ScannedAt, _ = time.Parse(timeFormat, scanStr)
	return img, nil
}

func (s *SQLiteStore) ListImages(ctx context.Context, params domain.ListParams) (domain.ListResult, error) {
	if params.Page < 1 {
		params.Page = 1
	}
	if params.PerPage < 1 {
		params.PerPage = 50
	}
	if params.PerPage > 200 {
		params.PerPage = 200
	}

	orderCol := sortColumn(params.Sort)
	orderDir := "ASC"
	if params.Order == "desc" {
		orderDir = "DESC"
	}

	var args []any
	where := ""
	if params.Search != "" {
		where = "WHERE filename LIKE ?"
		args = append(args, "%"+params.Search+"%")
	}

	// Count total.
	countQ := "SELECT COUNT(*) FROM images " + where
	var total int
	if err := s.db.QueryRowContext(ctx, countQ, args...).Scan(&total); err != nil {
		return domain.ListResult{}, fmt.Errorf("count images: %w", err)
	}

	pages := int(math.Ceil(float64(total) / float64(params.PerPage)))
	offset := (params.Page - 1) * params.PerPage

	selectQ := fmt.Sprintf(
		"SELECT id, relative_path, filename, width, height, file_size, modified_at, scanned_at FROM images %s ORDER BY %s %s LIMIT ? OFFSET ?",
		where, orderCol, orderDir,
	)
	queryArgs := append(args, params.PerPage, offset)

	rows, err := s.db.QueryContext(ctx, selectQ, queryArgs...)
	if err != nil {
		return domain.ListResult{}, fmt.Errorf("list images: %w", err)
	}
	defer rows.Close()

	images := make([]domain.Image, 0)
	for rows.Next() {
		var img domain.Image
		var modStr, scanStr string
		if err := rows.Scan(&img.ID, &img.RelativePath, &img.Filename,
			&img.Width, &img.Height, &img.FileSize, &modStr, &scanStr); err != nil {
			return domain.ListResult{}, fmt.Errorf("scan row: %w", err)
		}
		img.ModifiedAt, _ = time.Parse(timeFormat, modStr)
		img.ScannedAt, _ = time.Parse(timeFormat, scanStr)
		images = append(images, img)
	}
	if err := rows.Err(); err != nil {
		return domain.ListResult{}, fmt.Errorf("iterate rows: %w", err)
	}

	return domain.ListResult{
		Images:  images,
		Total:   total,
		Page:    params.Page,
		PerPage: params.PerPage,
		Pages:   pages,
	}, nil
}

// AllImageIDs returns a map of image ID -> modified_at for delta comparison.
func (s *SQLiteStore) AllImageIDs(ctx context.Context) (map[string]time.Time, error) {
	rows, err := s.db.QueryContext(ctx, "SELECT id, modified_at FROM images")
	if err != nil {
		return nil, fmt.Errorf("all image ids: %w", err)
	}
	defer rows.Close()

	result := make(map[string]time.Time)
	for rows.Next() {
		var id, modStr string
		if err := rows.Scan(&id, &modStr); err != nil {
			return nil, fmt.Errorf("scan id row: %w", err)
		}
		t, _ := time.Parse(timeFormat, modStr)
		result[id] = t
	}
	return result, rows.Err()
}

func sortColumn(sort string) string {
	switch sort {
	case "date":
		return "modified_at"
	case "size":
		return "file_size"
	default:
		return "filename"
	}
}
