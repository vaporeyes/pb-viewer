package processor

import (
	"context"
	"fmt"
	"image"
	"image/jpeg"
	_ "image/png"
	"os"
	"path/filepath"

	"github.com/disintegration/imaging"
)

const maxThumbDim = 200

// ThumbnailProcessor generates and caches JPEG thumbnails.
type ThumbnailProcessor struct {
	ImageRoot  string
	CacheDir   string
	Dispatcher *Dispatcher
}

// New creates a ThumbnailProcessor. It ensures cacheDir exists.
func New(imageRoot, cacheDir string, dispatcher *Dispatcher) (*ThumbnailProcessor, error) {
	if err := os.MkdirAll(cacheDir, 0o755); err != nil {
		return nil, fmt.Errorf("create cache dir: %w", err)
	}
	return &ThumbnailProcessor{
		ImageRoot:  imageRoot,
		CacheDir:   cacheDir,
		Dispatcher: dispatcher,
	}, nil
}

func (p *ThumbnailProcessor) cachePath(id string) string {
	return filepath.Join(p.CacheDir, id+".jpg")
}

// GetCachedThumbnail returns the cached thumbnail data if it exists.
func (p *ThumbnailProcessor) GetCachedThumbnail(id string) ([]byte, bool) {
	data, err := os.ReadFile(p.cachePath(id))
	if err != nil {
		return nil, false
	}
	return data, true
}

// InvalidateCache removes a cached thumbnail.
func (p *ThumbnailProcessor) InvalidateCache(id string) {
	os.Remove(p.cachePath(id))
}

// GenerateThumbnail decodes an image, resizes it, and caches the result.
// It uses the dispatcher to limit concurrency.
func (p *ThumbnailProcessor) GenerateThumbnail(ctx context.Context, id string, relativePath string) ([]byte, error) {
	return p.Dispatcher.Submit(ctx, func() ([]byte, error) {
		return p.generate(id, relativePath)
	})
}

func (p *ThumbnailProcessor) generate(id string, relativePath string) ([]byte, error) {
	srcPath := filepath.Join(p.ImageRoot, relativePath)

	f, err := os.Open(srcPath)
	if err != nil {
		return nil, fmt.Errorf("open image %s: %w", relativePath, err)
	}
	defer f.Close()

	src, _, err := image.Decode(f)
	if err != nil {
		return nil, fmt.Errorf("decode image %s: %w", relativePath, err)
	}

	thumb := imaging.Fit(src, maxThumbDim, maxThumbDim, imaging.Lanczos)

	buf := getBuffer()
	defer putBuffer(buf)

	if err := jpeg.Encode(buf, thumb, &jpeg.Options{Quality: 85}); err != nil {
		return nil, fmt.Errorf("encode thumbnail: %w", err)
	}

	data := make([]byte, buf.Len())
	copy(data, buf.Bytes())

	if err := os.WriteFile(p.cachePath(id), data, 0o644); err != nil {
		return nil, fmt.Errorf("cache thumbnail: %w", err)
	}

	return data, nil
}
