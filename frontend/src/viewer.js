// Viewer -- OpenSeadragon-based single image viewer with navigation.

export class Viewer {
  constructor(options = {}) {
    const {
      viewerContainerId = 'viewerContainer',
      gridViewId = 'gridView',
      osdElementId = 'openseadragon-viewer',
      imageInfoId = 'imageInfo',
    } = options;

    this._containerEl = document.getElementById(viewerContainerId);
    this._gridEl = document.getElementById(gridViewId);
    this._osdElementId = osdElementId;
    this._infoEl = document.getElementById(imageInfoId);

    this.osd = null;
    this._currentIndex = -1;
    this._images = [];

    // Public callbacks
    this.onClose = null;
    this.onNavigate = null;
    this.onLoadMore = null;
  }

  get isOpen() {
    return this._containerEl.style.display !== 'none' &&
      this._containerEl.style.display !== '';
  }

  open(imageRecord, index, images) {
    this._images = images;
    this._currentIndex = index;

    // Show viewer, hide grid
    this._containerEl.style.display = 'flex';
    this._gridEl.style.display = 'none';

    // Update info text
    this._infoEl.textContent =
      `${imageRecord.title} - ${imageRecord.width}x${imageRecord.height}px`;

    const tileSource = { type: 'image', url: imageRecord.full, buildPyramid: false };

    if (!this.osd) {
      this.osd = OpenSeadragon({
        id: this._osdElementId,
        prefixUrl: 'https://cdn.jsdelivr.net/npm/openseadragon@4.1.0/build/openseadragon/images/',
        tileSources: tileSource,
        immediateRender: true,
      });
    } else {
      this.osd.open(tileSource);
    }

    this._preloadAdjacent(index);
  }

  close() {
    this._containerEl.style.display = 'none';
    this._gridEl.style.display = '';

    if (this.osd) {
      this.osd.close();
    }

    if (this.onClose) {
      this.onClose();
    }
  }

  navigate(direction) {
    const newIndex = this._currentIndex + direction;

    if (newIndex < 0) return;

    if (newIndex >= this._images.length) {
      if (this.onLoadMore) this.onLoadMore();
      return;
    }

    const img = this._images[newIndex];
    this.open(img, newIndex, this._images);

    if (this.onNavigate) {
      this.onNavigate(newIndex);
    }
  }

  toggleFullscreen() {
    const el = document.getElementById(this._osdElementId);
    if (!document.fullscreenElement) {
      el.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen();
    }
  }

  _preloadAdjacent(index) {
    for (const offset of [-2, -1, 1, 2]) {
      const i = index + offset;
      if (i >= 0 && i < this._images.length) {
        const preload = new Image();
        preload.src = this._images[i].full;
      }
    }
  }
}
