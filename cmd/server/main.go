package main

import (
	"context"
	"flag"
	"log/slog"
	"os"
	"sync"

	"github.com/jsh/pb-viewer/internal/indexer"
	"github.com/jsh/pb-viewer/internal/processor"
	"github.com/jsh/pb-viewer/internal/scanner"
	"github.com/jsh/pb-viewer/internal/server"
)

func main() {
	root := flag.String("root", "", "image root directory (required)")
	port := flag.Int("port", envInt("PORT", 8080), "HTTP listen port")
	dbPath := flag.String("db", envStr("DB_PATH", "./metadata.db"), "SQLite database path")
	cacheDir := flag.String("cache", envStr("CACHE_DIR", "./thumbcache"), "thumbnail cache directory")
	workers := flag.Int("workers", envInt("WORKER_COUNT", 0), "thumbnail worker pool size (0 = GOMAXPROCS)")
	staticDir := flag.String("static", envStr("STATIC_DIR", "./frontend/src"), "static assets directory")
	flag.Parse()

	if *root == "" {
		slog.Error("--root is required")
		os.Exit(1)
	}

	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	ctx := context.Background()

	db, err := indexer.OpenDB(ctx, *dbPath)
	if err != nil {
		logger.Error("open database", "error", err)
		os.Exit(1)
	}
	store := indexer.New(db)
	defer store.Close()

	dispatcher := processor.NewDispatcher(*workers)

	proc, err := processor.New(*root, *cacheDir, dispatcher)
	if err != nil {
		logger.Error("init processor", "error", err)
		os.Exit(1)
	}

	sc := &scanner.Scanner{
		Root:   *root,
		Store:  store,
		Logger: logger,
	}

	// Prevent concurrent scans.
	var scanMu sync.Mutex
	scanFunc := func() {
		if !scanMu.TryLock() {
			logger.Info("scan already in progress, skipping")
			return
		}
		defer scanMu.Unlock()
		sc.Run(ctx)
	}

	// Initial background scan.
	go scanFunc()

	h := &server.Handlers{
		Store:     store,
		Processor: proc,
		Logger:    logger,
		ImageRoot: *root,
		ScanFunc:  scanFunc,
	}

	if err := server.Run(ctx, server.Config{
		Port:      *port,
		StaticDir: *staticDir,
		Logger:    logger,
		Handlers:  h,
	}); err != nil {
		logger.Error("server error", "error", err)
		os.Exit(1)
	}
}

func envStr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func envInt(key string, def int) int {
	v := os.Getenv(key)
	if v == "" {
		return def
	}
	var n int
	for _, c := range v {
		if c < '0' || c > '9' {
			return def
		}
		n = n*10 + int(c-'0')
	}
	return n
}
