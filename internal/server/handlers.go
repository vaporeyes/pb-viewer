package server

import (
	"crypto/md5"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"sync"

	"github.com/jsh/pb-viewer/internal/domain"
	"github.com/jsh/pb-viewer/internal/security"
)

// Handlers holds dependencies for HTTP endpoint handlers.
type Handlers struct {
	Store     domain.Store
	Processor domain.Processor
	Logger    *slog.Logger
	ImageRoot string // root directory for original images
	ScanFunc  func() // triggers a background rescan
}

func (h *Handlers) HandleListImages(w http.ResponseWriter, r *http.Request) {
	params := domain.ListParams{
		Page:    queryInt(r, "page", 1),
		PerPage: queryInt(r, "per_page", 50),
		Sort:    queryString(r, "sort", "name"),
		Order:   queryString(r, "order", "asc"),
		Search:  queryString(r, "search", ""),
	}

	result, err := h.Store.ListImages(r.Context(), params)
	if err != nil {
		h.jsonError(w, "failed to list images", http.StatusInternalServerError)
		h.Logger.Error("list images", "error", err)
		return
	}

	writeJSON(w, http.StatusOK, result)
}

func (h *Handlers) HandleGetThumbnail(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if len(id) != 32 {
		h.jsonError(w, "invalid image id", http.StatusBadRequest)
		return
	}

	// Check cache first.
	if data, ok := h.Processor.GetCachedThumbnail(id); ok {
		serveThumbnail(w, r, data)
		return
	}

	img, err := h.Store.GetImage(r.Context(), id)
	if err != nil {
		h.jsonError(w, "image not found", http.StatusNotFound)
		return
	}

	data, err := h.Processor.GenerateThumbnail(r.Context(), id, img.RelativePath)
	if err != nil {
		h.jsonError(w, "failed to generate thumbnail", http.StatusInternalServerError)
		h.Logger.Error("generate thumbnail", "id", id, "error", err)
		return
	}

	serveThumbnail(w, r, data)
}

func (h *Handlers) HandleGetImage(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if len(id) != 32 {
		h.jsonError(w, "invalid image id", http.StatusBadRequest)
		return
	}

	img, err := h.Store.GetImage(r.Context(), id)
	if err != nil {
		h.jsonError(w, "image not found", http.StatusNotFound)
		return
	}

	absPath, err := security.ValidatePath(h.ImageRoot, img.RelativePath)
	if err != nil {
		h.jsonError(w, "invalid image path", http.StatusForbidden)
		h.Logger.Error("path validation", "id", id, "error", err)
		return
	}

	http.ServeFile(w, r, absPath)
}

func (h *Handlers) HandleBatchThumbnails(w http.ResponseWriter, r *http.Request) {
	var req struct {
		IDs []string `json:"ids"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		h.jsonError(w, "invalid request body", http.StatusBadRequest)
		return
	}
	if len(req.IDs) > 50 {
		h.jsonError(w, "maximum 50 ids per request", http.StatusBadRequest)
		return
	}

	type result struct {
		id   string
		data string
		err  string
	}

	results := make(chan result, len(req.IDs))
	var wg sync.WaitGroup

	for _, id := range req.IDs {
		if len(id) != 32 {
			results <- result{id: id, err: "invalid image id"}
			continue
		}

		// Check cache first (no goroutine needed).
		if data, ok := h.Processor.GetCachedThumbnail(id); ok {
			results <- result{id: id, data: encodeBase64(data)}
			continue
		}

		wg.Add(1)
		go func(id string) {
			defer wg.Done()
			if r.Context().Err() != nil {
				results <- result{id: id, err: "request cancelled"}
				return
			}
			img, err := h.Store.GetImage(r.Context(), id)
			if err != nil {
				results <- result{id: id, err: "image not found"}
				return
			}
			data, err := h.Processor.GenerateThumbnail(r.Context(), id, img.RelativePath)
			if err != nil {
				h.Logger.Error("batch thumbnail", "id", id, "error", err)
				results <- result{id: id, err: "failed to generate thumbnail"}
				return
			}
			results <- result{id: id, data: encodeBase64(data)}
		}(id)
	}

	go func() {
		wg.Wait()
		close(results)
	}()

	thumbnails := make(map[string]string)
	errors := make(map[string]string)
	for res := range results {
		if res.err != "" {
			errors[res.id] = res.err
		} else {
			thumbnails[res.id] = res.data
		}
	}

	resp := map[string]any{
		"thumbnails": thumbnails,
		"errors":     errors,
	}
	writeJSON(w, http.StatusOK, resp)
}

func (h *Handlers) HandleScan(w http.ResponseWriter, r *http.Request) {
	if h.ScanFunc != nil {
		go h.ScanFunc()
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "started"})
}

func (h *Handlers) jsonError(w http.ResponseWriter, msg string, code int) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func queryInt(r *http.Request, key string, def int) int {
	s := r.URL.Query().Get(key)
	if s == "" {
		return def
	}
	v, err := strconv.Atoi(s)
	if err != nil {
		return def
	}
	return v
}

func queryString(r *http.Request, key, def string) string {
	s := r.URL.Query().Get(key)
	if s == "" {
		return def
	}
	return s
}

func encodeBase64(data []byte) string {
	return base64.StdEncoding.EncodeToString(data)
}

func serveThumbnail(w http.ResponseWriter, r *http.Request, data []byte) {
	etag := fmt.Sprintf(`"%x"`, md5.Sum(data))
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "public, max-age=86400")
	w.Header().Set("Content-Type", "image/jpeg")

	if r.Header.Get("If-None-Match") == etag {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Write(data)
}
