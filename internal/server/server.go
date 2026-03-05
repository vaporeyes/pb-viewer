package server

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
)

// Config holds server configuration.
type Config struct {
	Port      int
	StaticDir string
	Logger    *slog.Logger
	Handlers  *Handlers
}

// Run starts the HTTP server and blocks until shutdown.
func Run(ctx context.Context, cfg Config) error {
	mux := http.NewServeMux()

	h := cfg.Handlers

	// API routes (Go 1.22 pattern syntax).
	mux.HandleFunc("GET /api/images", h.HandleListImages)
	mux.HandleFunc("GET /api/thumbnail/{id}", h.HandleGetThumbnail)
	mux.HandleFunc("POST /api/thumbnails/batch", h.HandleBatchThumbnails)
	mux.HandleFunc("GET /api/image/{id}", h.HandleGetImage)
	mux.HandleFunc("GET /api/scan", h.HandleScan)

	// Static files.
	fs := http.FileServer(http.Dir(cfg.StaticDir))
	mux.Handle("/", fs)

	// Middleware chain: security headers -> CORS -> logging -> mux.
	var handler http.Handler = mux
	handler = CORS("*", handler)
	handler = SecurityHeaders(handler)
	handler = RequestLogger(cfg.Logger, handler)

	srv := &http.Server{
		Addr:         fmt.Sprintf(":%d", cfg.Port),
		Handler:      handler,
		ReadTimeout:  30 * time.Second,
		WriteTimeout: 60 * time.Second,
		IdleTimeout:  120 * time.Second,
	}

	// Graceful shutdown on SIGINT/SIGTERM.
	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()

	errCh := make(chan error, 1)
	go func() {
		cfg.Logger.Info("server starting", "port", cfg.Port)
		errCh <- srv.ListenAndServe()
	}()

	select {
	case err := <-errCh:
		if err != nil && err != http.ErrServerClosed {
			return fmt.Errorf("listen: %w", err)
		}
	case <-ctx.Done():
		cfg.Logger.Info("shutting down")
		shutCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := srv.Shutdown(shutCtx); err != nil {
			return fmt.Errorf("shutdown: %w", err)
		}
	}

	return nil
}
