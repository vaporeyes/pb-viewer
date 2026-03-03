package scanner

import (
	"context"
	"crypto/md5"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jsh/pb-viewer/internal/domain"

	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"
)

var supportedExts = map[string]bool{
	".jpg": true, ".jpeg": true, ".png": true, ".gif": true,
	".bmp": true, ".tiff": true, ".tif": true, ".webp": true,
}

// Scanner recursively discovers images and syncs the index.
type Scanner struct {
	Root   string
	Store  domain.Store
	Logger *slog.Logger
}

// Run performs a full scan: discovers files, compares with the DB,
// and inserts/updates/deletes as needed.
func (s *Scanner) Run(ctx context.Context) domain.ScanResult {
	start := time.Now()
	result := domain.ScanResult{}

	existing, err := s.Store.AllImageIDs(ctx)
	if err != nil {
		s.Logger.Error("load existing ids", "error", err)
		result.Errors = append(result.Errors, err)
		return result
	}

	seen := make(map[string]bool)

	err = filepath.WalkDir(s.Root, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			result.Errors = append(result.Errors, err)
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if d.IsDir() {
			return nil
		}

		ext := strings.ToLower(filepath.Ext(path))
		if !supportedExts[ext] {
			return nil
		}

		result.TotalFound++

		rel, err := filepath.Rel(s.Root, path)
		if err != nil {
			result.Errors = append(result.Errors, err)
			return nil
		}

		id := fmt.Sprintf("%x", md5.Sum([]byte(rel)))
		seen[id] = true

		info, err := d.Info()
		if err != nil {
			result.Errors = append(result.Errors, err)
			return nil
		}
		modTime := info.ModTime().UTC()

		if prevMod, exists := existing[id]; exists && prevMod.Equal(modTime) {
			return nil
		}

		w, h := decodeImageDimensions(path)

		img := domain.Image{
			ID:           id,
			RelativePath: rel,
			Filename:     filepath.Base(rel),
			Width:        w,
			Height:       h,
			FileSize:     info.Size(),
			ModifiedAt:   modTime,
			ScannedAt:    time.Now().UTC(),
		}

		if err := s.Store.UpsertImage(ctx, img); err != nil {
			s.Logger.Error("upsert image", "path", rel, "error", err)
			result.Errors = append(result.Errors, err)
			return nil
		}

		if _, existed := existing[id]; existed {
			result.Updated++
		} else {
			result.NewIndexed++
		}

		return nil
	})
	if err != nil {
		result.Errors = append(result.Errors, err)
	}

	// Remove images no longer on disk.
	for id := range existing {
		if !seen[id] {
			if err := s.Store.DeleteImage(ctx, id); err != nil {
				s.Logger.Error("delete image", "id", id, "error", err)
				result.Errors = append(result.Errors, err)
				continue
			}
			result.Removed++
		}
	}

	result.Duration = time.Since(start)
	s.Logger.Info("scan complete",
		"total", result.TotalFound,
		"new", result.NewIndexed,
		"updated", result.Updated,
		"removed", result.Removed,
		"errors", len(result.Errors),
		"duration", result.Duration,
	)

	return result
}

func decodeImageDimensions(path string) (int, int) {
	f, err := os.Open(path)
	if err != nil {
		return 0, 0
	}
	defer f.Close()

	cfg, _, err := image.DecodeConfig(f)
	if err != nil {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}
