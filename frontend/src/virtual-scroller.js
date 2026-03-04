// VirtualScroller: DOM-recycling grid with mathematical layout.
// Constitution: < 200 DOM nodes, translate3d positioning, rAF-driven scroll.

export class VirtualScroller {
    constructor(container, archive) {
        this.container = container;
        this.archive = archive;
        this.items = [];
        this.visibleRange = { start: -1, end: -1 };
        this.cellSize = 150;
        this.gap = 10;
        this.buffer = 3;         // rows above/below viewport
        this.columnsPerRow = 1;
        this.totalRows = 0;
        this.pool = [];          // recycled tile elements
        this.activeTiles = new Map(); // index -> tile element
        this.imageLoader = null; // set externally
        this.onTileClick = null; // callback(index)
        this.rafId = null;
        this.needsUpdate = false;

        this._setup();
    }

    setImageLoader(loader) {
        this.imageLoader = loader;
    }

    _setup() {
        this.viewport = document.createElement('div');
        this.viewport.className = 'virtual-viewport';

        this.content = document.createElement('div');
        this.content.className = 'virtual-content';

        this.container.innerHTML = '';
        this.viewport.appendChild(this.content);
        this.container.appendChild(this.viewport);

        // Sentinel for infinite scroll
        this.sentinel = document.createElement('div');
        this.sentinel.className = 'load-more-sentinel';
        this.sentinelObserver = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting && this.archive.hasMore && this.archive.hasMore()) {
                this.archive.loadMoreImages();
            }
        }, { root: this.viewport, rootMargin: '200px' });

        // Scroll handler via rAF
        this.viewport.addEventListener('scroll', () => {
            this._scheduleUpdate();
        }, { passive: true });

        // Resize recalculation
        this._resizeObserver = new ResizeObserver(() => {
            this._recalcLayout();
            this._scheduleUpdate();
        });
        this._resizeObserver.observe(this.viewport);

        // Delegated click handler
        this.content.addEventListener('click', (e) => {
            const tile = e.target.closest('.image-tile');
            if (tile && this.onTileClick) {
                this.onTileClick(parseInt(tile.dataset.index, 10));
            }
        });
    }

    _scheduleUpdate() {
        if (this.needsUpdate) return;
        this.needsUpdate = true;
        this.rafId = requestAnimationFrame(() => {
            this.needsUpdate = false;
            this._updateVisibleItems();
        });
    }

    // -- Public API --

    setItems(items) {
        this.items = items;
        this._recycleAll();
        this.visibleRange = { start: -1, end: -1 };
        this._recalcLayout();
        this._updateVisibleItems();
    }

    addItems(newItems) {
        this.items = [...this.items, ...newItems];
        this._recalcLayout();
        this._scheduleUpdate();
    }

    updateZoom(size) {
        this.cellSize = size;
        this.gap = Math.max(2, Math.floor(size / 15));
        this._recycleAll();
        this.visibleRange = { start: -1, end: -1 };
        this._recalcLayout();
        this._updateVisibleItems();
    }

    scrollToTop() {
        this.viewport.scrollTop = 0;
    }

    // -- Layout math --

    _recalcLayout() {
        const w = this.viewport.clientWidth;
        this.columnsPerRow = Math.max(1, Math.floor(w / (this.cellSize + this.gap)));
        this.totalRows = Math.ceil(this.items.length / this.columnsPerRow);
        const totalHeight = this.totalRows * (this.cellSize + this.gap) + 100;
        this.content.style.height = `${totalHeight}px`;
    }

    _updateVisibleItems() {
        const scrollTop = this.viewport.scrollTop;
        const viewportHeight = this.viewport.clientHeight;
        const rowHeight = this.cellSize + this.gap;

        const startRow = Math.max(0, Math.floor(scrollTop / rowHeight) - this.buffer);
        const endRow = Math.min(
            this.totalRows,
            Math.ceil((scrollTop + viewportHeight) / rowHeight) + this.buffer
        );

        const newStart = startRow * this.columnsPerRow;
        const newEnd = Math.min(this.items.length, endRow * this.columnsPerRow);

        // Skip if range unchanged
        if (newStart === this.visibleRange.start && newEnd === this.visibleRange.end) {
            return;
        }

        const oldStart = this.visibleRange.start;
        const oldEnd = this.visibleRange.end;
        this.visibleRange = { start: newStart, end: newEnd };

        // Recycle tiles that left the visible range
        for (const [idx, tile] of this.activeTiles) {
            if (idx < newStart || idx >= newEnd) {
                this._recycleTile(tile);
                this.activeTiles.delete(idx);
            }
        }

        // Create/reuse tiles for newly visible items
        for (let i = newStart; i < newEnd; i++) {
            if (this.activeTiles.has(i)) continue;
            const item = this.items[i];
            if (!item) continue;

            const tile = this._acquireTile(item, i);
            this._positionTile(tile, i);
            this.activeTiles.set(i, tile);

            if (!tile.parentNode) {
                this.content.appendChild(tile);
            }
        }

        // Update sentinel
        this._updateSentinel();
    }

    // -- Tile lifecycle (DOM recycling) --

    _acquireTile(item, index) {
        let tile;
        if (this.pool.length > 0) {
            tile = this.pool.pop();
        } else {
            tile = this._buildTileElement();
        }

        tile.dataset.index = index;
        tile.dataset.id = item.id;
        tile.className = 'image-tile';

        const img = tile.querySelector('.tile-image');
        img.alt = item.title || 'Image';
        img.src = '';

        // Update or create info overlay
        this._updateTileInfo(tile, item);

        // Load thumbnail via ImageLoader
        if (this.imageLoader) {
            const priority = Math.max(0, 10 - Math.floor(index / this.columnsPerRow));
            this.imageLoader.loadImage(item.thumbnail, priority, true)
                .then(url => {
                    // Verify tile still shows same item (may have been recycled)
                    if (tile.dataset.id === item.id) {
                        img.src = url;
                        tile.classList.add('loaded');
                    }
                })
                .catch(() => {
                    if (tile.dataset.id === item.id) {
                        tile.classList.add('error');
                    }
                });
        }

        return tile;
    }

    _buildTileElement() {
        const tile = document.createElement('div');
        tile.className = 'image-tile';
        const img = document.createElement('img');
        img.className = 'tile-image';
        img.loading = 'lazy';
        img.decoding = 'async';
        tile.appendChild(img);
        return tile;
    }

    _recycleTile(tile) {
        const img = tile.querySelector('.tile-image');
        if (img) {
            const src = img.src;
            img.src = '';
            if (src && src.startsWith('blob:')) {
                URL.revokeObjectURL(src);
            }
        }
        tile.classList.remove('loaded', 'error');

        // Remove info overlay if present
        const info = tile.querySelector('.tile-info');
        if (info) info.remove();

        if (tile.parentNode) {
            tile.parentNode.removeChild(tile);
        }
        this.pool.push(tile);
    }

    _recycleAll() {
        for (const [idx, tile] of this.activeTiles) {
            this._recycleTile(tile);
        }
        this.activeTiles.clear();
    }

    _positionTile(tile, index) {
        const row = Math.floor(index / this.columnsPerRow);
        const col = index % this.columnsPerRow;
        const x = col * (this.cellSize + this.gap);
        const y = row * (this.cellSize + this.gap);
        tile.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        tile.style.width = `${this.cellSize}px`;
        tile.style.height = `${this.cellSize}px`;
    }

    _updateTileInfo(tile, item) {
        let info = tile.querySelector('.tile-info');
        if (this.cellSize > 100) {
            if (!info) {
                info = document.createElement('div');
                info.className = 'tile-info';
                tile.appendChild(info);
            }
            info.innerHTML = `<h4>${item.title || 'Untitled'}</h4>${this.cellSize > 150 ? `<p>${item.date || ''}</p>` : ''}`;
        } else if (info) {
            info.remove();
        }
    }

    _updateSentinel() {
        this.sentinelObserver.disconnect();
        if (this.sentinel.parentNode) {
            this.sentinel.parentNode.removeChild(this.sentinel);
        }
        if (this.archive.hasMore && this.archive.hasMore()) {
            this.content.appendChild(this.sentinel);
            this.sentinelObserver.observe(this.sentinel);
        }
    }
}
