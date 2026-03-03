package processor

import (
	"context"
	"fmt"
	"runtime"
)

// Dispatcher limits concurrent thumbnail generation.
type Dispatcher struct {
	sem chan struct{}
}

// NewDispatcher creates a dispatcher with the given concurrency limit.
// If workers <= 0, defaults to GOMAXPROCS.
func NewDispatcher(workers int) *Dispatcher {
	if workers <= 0 {
		workers = runtime.GOMAXPROCS(0)
	}
	return &Dispatcher{
		sem: make(chan struct{}, workers),
	}
}

// Submit runs fn with bounded concurrency. It blocks until a worker
// slot is available or ctx is cancelled.
func (d *Dispatcher) Submit(ctx context.Context, fn func() ([]byte, error)) ([]byte, error) {
	select {
	case d.sem <- struct{}{}:
		defer func() { <-d.sem }()
		return fn()
	case <-ctx.Done():
		return nil, fmt.Errorf("dispatcher: %w", ctx.Err())
	}
}
