import { ImageLoader } from './image-loader.js';
import { VirtualScroller } from './virtual-scroller.js';
import { UrlState } from './url-state.js';

class App {
  constructor() {
    this.images = [];
    this.sort = 'name';
    this.order = 'asc';
    this.page = 0;
    this.totalPages = 0;
    this.totalImages = 0;
    this.loading = false;

    this.loader = new ImageLoader();
    this.gridEl = document.getElementById('grid');
    this.sortSelect = document.getElementById('sort-select');
    this.shuffleBtn = document.getElementById('shuffle-btn');
    this.zoomSlider = document.getElementById('zoom-slider');
    this.viewerEl = document.getElementById('viewer');
    this.viewerContainerEl = document.getElementById('viewer-container');

    this.scroller = new VirtualScroller(this.gridEl, {
      onTileCreate: () => this._createTile(),
      onTileBind: (tile, index) => this._bindTile(tile, index),
      onTileRecycle: (tile) => this._recycleTile(tile),
      onLoadMore: () => this._loadNextPage(),
    });

    this._emptyEl = null;
    this.viewer = null;
    this.viewerOpen = false;
    this.viewerIndex = -1;
    this.savedScrollTop = 0;
    this._suppressUrlWrite = false;
    this._pendingImageId = null;

    this._bindEvents();
    this._initFromUrl();
  }

  // --- Tile lifecycle ---

  _createTile() {
    const el = document.createElement('div');
    el.className = 'tile';
    const img = document.createElement('img');
    img.alt = '';
    el.appendChild(img);
    return { element: el, imgElement: img, imageId: null, objectUrl: null, loaded: false };
  }

  _bindTile(tile, index) {
    const image = this.images[index];
    if (!image) return;

    tile.imageId = image.id;
    tile.loaded = false;
    tile.element.classList.remove('error');
    tile.imgElement.classList.remove('loaded');
    tile.imgElement.src = '';
    tile.element.dataset.index = index;

    this.loader.onDecoded(image.id, (objectUrl, error) => {
      if (error) {
        tile.element.classList.add('error');
        return;
      }
      if (tile.imageId === image.id) {
        tile.objectUrl = objectUrl;
        tile.imgElement.src = objectUrl;
        tile.imgElement.classList.add('loaded');
        tile.loaded = true;
      }
    });

    this.loader.requestBatch([image.id]);
  }

  _recycleTile(tile) {
    if (tile.imageId) {
      this.loader.removeCallback(tile.imageId);
    }
    if (tile.objectUrl) {
      this.loader.revokeUrl(tile.imageId);
      tile.objectUrl = null;
    }
    tile.imageId = null;
    tile.loaded = false;
    tile.imgElement.classList.remove('loaded');
    tile.imgElement.src = '';
    tile.element.classList.remove('error');
  }

  // --- URL state ---

  _initFromUrl() {
    const state = UrlState.read();
    this.sort = state.sort;
    this.order = state.order;
    this.sortSelect.value = `${state.sort}-${state.order}`;
    if (state.imageId) {
      this._pendingImageId = state.imageId;
    }
    UrlState.replace({ sort: this.sort, order: this.order, imageId: state.imageId });
    this._loadNextPage();
  }

  _writeUrl() {
    if (this._suppressUrlWrite) return;
    const imageId = this.viewerOpen ? this.images[this.viewerIndex]?.id : null;
    UrlState.write({ sort: this.sort, order: this.order, imageId });
  }

  _onPopState() {
    this._suppressUrlWrite = true;
    const state = UrlState.read();

    // Handle sort change.
    if (state.sort !== this.sort || state.order !== this.order) {
      this.sort = state.sort;
      this.order = state.order;
      this.sortSelect.value = `${state.sort}-${state.order}`;
      this._resetAndReload();
    }

    // Handle viewer state.
    if (state.imageId) {
      const index = this.images.findIndex(img => img.id === state.imageId);
      if (index >= 0) {
        this._openViewer(index);
      }
    } else if (this.viewerOpen) {
      this._closeViewer();
    }

    this._suppressUrlWrite = false;
  }

  // --- Data loading ---

  async _loadNextPage() {
    if (this.loading) return;
    if (this.page > 0 && this.page >= this.totalPages) return;

    this.loading = true;
    const nextPage = this.page + 1;

    try {
      const params = new URLSearchParams({
        page: nextPage,
        per_page: 50,
        sort: this.sort,
        order: this.order,
      });
      const resp = await fetch(`/api/images?${params}`);
      if (!resp.ok) return;
      const data = await resp.json();

      this.page = data.page;
      this.totalPages = data.pages;
      this.totalImages = data.total;

      for (const img of data.images) {
        this.images.push(img);
      }

      this._hideEmptyState();
      this.scroller.setItems(this.images.length);

      if (this.images.length === 0 && this.totalImages === 0) {
        this._showEmptyState();
      }

      // Open viewer for pending deep-link imageId.
      if (this._pendingImageId) {
        const index = this.images.findIndex(img => img.id === this._pendingImageId);
        if (index >= 0) {
          this._pendingImageId = null;
          this._openViewer(index);
        }
      }
    } catch (err) {
      // Network error; silently ignore.
    } finally {
      this.loading = false;
    }
  }

  _resetAndReload() {
    this.loader.cleanup();
    this.images = [];
    this.page = 0;
    this.totalPages = 0;
    this.totalImages = 0;
    this.scroller.setItems(0);
    this.scroller.refresh();
    this.gridEl.scrollTop = 0;
    this._loadNextPage();
  }

  // --- Empty state ---

  _showEmptyState() {
    if (this._emptyEl) return;
    this._emptyEl = document.createElement('div');
    this._emptyEl.className = 'empty-state';
    this._emptyEl.textContent = 'No images found';
    this.gridEl.appendChild(this._emptyEl);
  }

  _hideEmptyState() {
    if (this._emptyEl) {
      this._emptyEl.remove();
      this._emptyEl = null;
    }
  }

  // --- Event handlers ---

  _bindEvents() {
    // Sort dropdown.
    this.sortSelect.addEventListener('change', () => {
      const val = this.sortSelect.value;
      const [sort, order] = val.split('-');
      this.sort = sort;
      this.order = order;
      this._resetAndReload();
      this._writeUrl();
    });

    // Shuffle button.
    this.shuffleBtn.addEventListener('click', () => {
      this._shuffleImages();
    });

    // Grid click delegation for viewer.
    this.gridEl.addEventListener('click', (e) => {
      const tileEl = e.target.closest('.tile');
      if (!tileEl) return;
      const index = parseInt(tileEl.dataset.index, 10);
      if (isNaN(index) || !this.images[index]) return;
      this._openViewer(index);
    });

    // Keyboard handler (viewer).
    document.addEventListener('keydown', (e) => {
      if (!this.viewerOpen) return;
      switch (e.key) {
        case 'Escape':
          this._closeViewer();
          break;
        case 'j':
        case 'ArrowRight':
        case 'ArrowDown':
          this._navigateViewer(1);
          break;
        case 'k':
        case 'ArrowLeft':
        case 'ArrowUp':
          this._navigateViewer(-1);
          break;
        case 'f':
          this._toggleFullscreen();
          break;
      }
    });

    // Popstate handler (browser back/forward).
    window.addEventListener('popstate', () => this._onPopState());

    // Zoom slider.
    this.zoomSlider.addEventListener('input', () => {
      const value = parseFloat(this.zoomSlider.value);
      // Non-linear mapping: finer control at small sizes.
      const tileSize = Math.round(50 + 450 * value * value);
      this.gridEl.style.setProperty('--tile-size', tileSize + 'px');
      // Cancel stale fetches/decodes from the previous tile size.
      this.loader.cancelPending();
      // Preserve scroll context.
      const range = this.scroller.getVisibleRange();
      const centerIndex = Math.floor((range.startIndex + range.endIndex) / 2);
      this.scroller.setTileSize(tileSize);
      if (centerIndex > 0) {
        this.scroller.scrollToIndex(centerIndex);
      }
    });
  }

  // --- Shuffle ---

  _shuffleImages() {
    // Fisher-Yates shuffle.
    for (let i = this.images.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = this.images[i];
      this.images[i] = this.images[j];
      this.images[j] = tmp;
    }
    this.loader.cleanup();
    this.scroller.refresh();
    this.gridEl.scrollTop = 0;
    this._writeUrl();
  }

  // --- Viewer ---

  _openViewer(index) {
    const image = this.images[index];
    if (!image) return;

    this.savedScrollTop = this.gridEl.scrollTop;
    this.viewerIndex = index;
    this.viewerOpen = true;
    this.viewerEl.classList.remove('hidden');

    // Destroy previous OSD instance if any.
    if (this.viewer) {
      this.viewer.destroy();
      this.viewer = null;
    }

    // Wait for OpenSeadragon to be available.
    if (typeof OpenSeadragon === 'undefined') return;

    this.viewer = OpenSeadragon({
      element: this.viewerContainerEl,
      tileSources: { type: 'image', url: `/api/image/${image.id}` },
      showNavigationControl: false,
      gestureSettingsMouse: { scrollToZoom: true },
      animationTime: 0.3,
      minZoomImageRatio: 0.5,
      maxZoomPixelRatio: 10,
    });

    this._prefetchAdjacent(index);
    this._writeUrl();
  }

  _closeViewer() {
    this.viewerOpen = false;
    this.viewerEl.classList.add('hidden');
    if (this.viewer) {
      this.viewer.destroy();
      this.viewer = null;
    }
    this.viewerContainerEl.innerHTML = '';
    this.gridEl.scrollTop = this.savedScrollTop;
    this._writeUrl();
  }

  _navigateViewer(direction) {
    const newIndex = this.viewerIndex + direction;
    if (newIndex < 0 || newIndex >= this.images.length) return;

    // If near the end, trigger load more.
    if (newIndex >= this.images.length - 10) {
      this._loadNextPage();
    }

    this._openViewer(newIndex);
  }

  _prefetchAdjacent(index) {
    for (let offset = -2; offset <= 2; offset++) {
      if (offset === 0) continue;
      const adj = index + offset;
      if (adj >= 0 && adj < this.images.length) {
        const img = new Image();
        img.src = `/api/image/${this.images[adj].id}`;
      }
    }
  }

  _toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      this.viewerEl.requestFullscreen();
    }
  }
}

// Boot.
new App();
