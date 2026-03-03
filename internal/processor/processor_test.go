package processor

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"os"
	"path/filepath"
	"testing"
)

func createTestJPEG(t testing.TB, dir string, name string, w, h int) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		for x := range w {
			img.Set(x, y, color.RGBA{
				R: uint8(x % 256),
				G: uint8(y % 256),
				B: 128,
				A: 255,
			})
		}
	}

	path := filepath.Join(dir, name)
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	if err := jpeg.Encode(f, img, &jpeg.Options{Quality: 85}); err != nil {
		t.Fatal(err)
	}
	return path
}

func TestGenerateThumbnail(t *testing.T) {
	dir := t.TempDir()
	cacheDir := filepath.Join(dir, "cache")
	imgDir := filepath.Join(dir, "images")
	os.MkdirAll(imgDir, 0o755)

	createTestJPEG(t, imgDir, "test.jpg", 800, 600)

	d := NewDispatcher(2)
	proc, err := New(imgDir, cacheDir, d)
	if err != nil {
		t.Fatal(err)
	}

	data, err := proc.GenerateThumbnail(context.Background(), "abc123", "test.jpg")
	if err != nil {
		t.Fatal(err)
	}

	if len(data) == 0 {
		t.Fatal("thumbnail data is empty")
	}

	// Verify it's valid JPEG.
	_, err = jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("generated thumbnail is not valid JPEG: %v", err)
	}

	// Verify cache hit.
	cached, ok := proc.GetCachedThumbnail("abc123")
	if !ok {
		t.Fatal("expected cache hit")
	}
	if len(cached) != len(data) {
		t.Fatalf("cache size mismatch: got %d, want %d", len(cached), len(data))
	}
}

func BenchmarkGenerateThumbnail_800x600(b *testing.B) {
	benchmarkThumbnail(b, 800, 600)
}

func BenchmarkGenerateThumbnail_4000x3000(b *testing.B) {
	benchmarkThumbnail(b, 4000, 3000)
}

func benchmarkThumbnail(b *testing.B, w, h int) {
	dir := b.TempDir()
	cacheDir := filepath.Join(dir, "cache")
	imgDir := filepath.Join(dir, "images")
	os.MkdirAll(imgDir, 0o755)

	createTestJPEG(b, imgDir, "bench.jpg", w, h)

	d := NewDispatcher(1)
	proc, err := New(imgDir, cacheDir, d)
	if err != nil {
		b.Fatal(err)
	}

	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		// Remove cache to force regeneration each iteration.
		os.Remove(proc.cachePath("benchid"))
		_, err := proc.GenerateThumbnail(context.Background(), "benchid", "bench.jpg")
		if err != nil {
			b.Fatal(err)
		}
	}
}
