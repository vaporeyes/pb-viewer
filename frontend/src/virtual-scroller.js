// VirtualScroller: coordinate-based virtual grid with DOM recycling.
// Positions tiles mathematically (no DOM measurement).
// Enforces a 200-node cap via a recycling pool.
// All positioning via translate3d for GPU compositing.

const MAX_TILES = 200;
const BUFFER_SCREENS = 1;

export class VirtualScroller {
  constructor(container, { onTileCreate, onTileBind, onTileRecycle, onLoadMore }) {
    this._container = container;
    this._onTileCreate = onTileCreate;
    this._onTileBind = onTileBind;
    this._onTileRecycle = onTileRecycle;
    this._onLoadMore = onLoadMore;

    this._totalCount = 0;
    this._tileSize = 150;
    this._gap = 4;
    this._columns = 1;
    this._containerWidth = 0;
    this._containerHeight = 0;

    // Active tiles: Map<index, tile>
    this._activeTiles = new Map();
    // Recycling pool: array of free tile objects
    this._pool = [];

    this._rafPending = false;

    // Create virtual viewport (sized to total content height).
    this._viewport = document.createElement('div');
    this._viewport.className = 'virtual-viewport';
    this._container.appendChild(this._viewport);

    // Sentinel for infinite scroll.
    this._sentinel = document.createElement('div');
    this._sentinel.className = 'sentinel';
    this._viewport.appendChild(this._sentinel);

    // IntersectionObserver for sentinel.
    this._sentinelObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && this._onLoadMore) {
          this._onLoadMore();
        }
      },
      { root: this._container, rootMargin: '200px' }
    );
    this._sentinelObserver.observe(this._sentinel);

    // ResizeObserver for container dimensions.
    this._resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      this._containerWidth = entry.contentRect.width;
      this._containerHeight = entry.contentRect.height;
      this._recalcColumns();
      this._scheduleUpdate();
    });
    this._resizeObserver.observe(this._container);

    // Scroll handler (rAF-gated).
    this._container.addEventListener('scroll', () => this._scheduleUpdate(), { passive: true });
  }

  setItems(count) {
    this._totalCount = count;
    this._updateViewportHeight();
    this._scheduleUpdate();
  }

  setTileSize(px) {
    this._tileSize = px;
    this._recalcColumns();
    this._updateViewportHeight();
    this._scheduleUpdate();
  }

  getVisibleRange() {
    const scrollTop = this._container.scrollTop;
    const cellSize = this._tileSize + this._gap;
    const buffer = this._containerHeight * BUFFER_SCREENS;

    const firstVisibleRow = Math.max(0, Math.floor((scrollTop - buffer) / cellSize));
    const lastVisibleRow = Math.ceil((scrollTop + this._containerHeight + buffer) / cellSize);

    const startIndex = firstVisibleRow * this._columns;
    const endIndex = Math.min(lastVisibleRow * this._columns, this._totalCount);

    return { startIndex, endIndex };
  }

  scrollToIndex(index) {
    const row = Math.floor(index / this._columns);
    const cellSize = this._tileSize + this._gap;
    this._container.scrollTop = row * cellSize;
  }

  // Force all active tiles to recycle and re-render.
  refresh() {
    this._recycleAll();
    this._scheduleUpdate();
  }

  _recalcColumns() {
    const cellSize = this._tileSize + this._gap;
    this._columns = Math.max(1, Math.floor(this._containerWidth / cellSize));
  }

  _updateViewportHeight() {
    const rows = Math.ceil(this._totalCount / Math.max(1, this._columns));
    const cellSize = this._tileSize + this._gap;
    this._viewport.style.height = (rows * cellSize) + 'px';
  }

  _scheduleUpdate() {
    if (this._rafPending) return;
    this._rafPending = true;
    requestAnimationFrame(() => {
      this._rafPending = false;
      this._update();
    });
  }

  _update() {
    if (this._totalCount === 0) {
      this._recycleAll();
      return;
    }

    const { startIndex, endIndex } = this.getVisibleRange();
    const cellSize = this._tileSize + this._gap;

    // Recycle tiles that are no longer in range.
    for (const [index, tile] of this._activeTiles) {
      if (index < startIndex || index >= endIndex) {
        this._recycleTile(index, tile);
      }
    }

    // Bind tiles for visible range.
    for (let i = startIndex; i < endIndex; i++) {
      if (this._activeTiles.has(i)) {
        // Already active -- reposition in case tileSize changed.
        const tile = this._activeTiles.get(i);
        const col = i % this._columns;
        const row = Math.floor(i / this._columns);
        tile.element.style.transform = `translate3d(${col * cellSize}px, ${row * cellSize}px, 0)`;
        tile.element.style.width = this._tileSize + 'px';
        tile.element.style.height = this._tileSize + 'px';
        continue;
      }

      // Guard: do not exceed MAX_TILES.
      if (this._activeTiles.size >= MAX_TILES) break;

      const tile = this._acquireTile();
      const col = i % this._columns;
      const row = Math.floor(i / this._columns);

      tile.element.style.transform = `translate3d(${col * cellSize}px, ${row * cellSize}px, 0)`;
      tile.element.style.width = this._tileSize + 'px';
      tile.element.style.height = this._tileSize + 'px';

      this._activeTiles.set(i, tile);
      this._onTileBind(tile, i);
    }
  }

  _acquireTile() {
    if (this._pool.length > 0) {
      return this._pool.pop();
    }
    const tile = this._onTileCreate();
    this._viewport.appendChild(tile.element);
    return tile;
  }

  _recycleTile(index, tile) {
    this._activeTiles.delete(index);
    this._onTileRecycle(tile);
    this._pool.push(tile);
  }

  _recycleAll() {
    for (const [index, tile] of this._activeTiles) {
      this._onTileRecycle(tile);
      this._pool.push(tile);
    }
    this._activeTiles.clear();
  }
}
