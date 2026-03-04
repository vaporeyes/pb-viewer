// App: orchestrator wiring ImageLoader, VirtualScroller, Viewer, and UrlState.

import { ImageLoader } from './image-loader.js';
import { VirtualScroller } from './virtual-scroller.js';
import { Viewer } from './viewer.js';
import { UrlState } from './url-state.js';

class App {
    constructor() {
        this.images = [];
        this.loadedIds = new Set();
        this.currentPage = 0;
        this.imagesPerPage = 50;
        this.totalImages = 0;
        this.isLoading = false;
        this.useLocalServer = true;
        this.serverUrl = window.location.origin.includes('file://')
            ? 'http://localhost:8000'
            : window.location.origin;
        this.zoomLevel = 150;

        this.imageLoader = new ImageLoader();
        this.scroller = null;
        this.viewer = null;

        this._init();
    }

    async _init() {
        // Restore URL state before anything else
        const urlState = UrlState.read();
        const sortEl = document.getElementById('sortBy');
        if (urlState.sort) sortEl.value = urlState.sort;

        this._setupEventListeners();
        await this._checkServerConnection();
        this._initScroller();
        this._initViewer();
        await this._loadInitialImages();

        // Deep-link: open viewer to specific image if URL has ?image=
        if (urlState.imageId) {
            const idx = this.images.findIndex(img => img.id === urlState.imageId);
            if (idx >= 0) {
                this.openViewer(idx);
            }
        }
    }

    _initScroller() {
        const gridContainer = document.querySelector('.grid-container');
        this.scroller = new VirtualScroller(gridContainer, this);
        this.scroller.setImageLoader(this.imageLoader);
        this.scroller.updateZoom(this.zoomLevel);
        this.scroller.onTileClick = (index) => this.openViewer(index);
    }

    _initViewer() {
        this.viewer = new Viewer();
        this.viewer.onClose = () => {
            UrlState.write({ sort: document.getElementById('sortBy').value });
        };
        this.viewer.onNavigate = (index) => {
            const img = this.images[index];
            if (img) {
                UrlState.write({
                    sort: document.getElementById('sortBy').value,
                    imageId: img.id,
                });
            }
        };
        this.viewer.onLoadMore = () => {
            this.loadMoreImages().then(() => {
                // Retry navigation after loading
                if (this.viewer.isOpen) {
                    this.viewer.navigate(1);
                }
            });
        };
    }

    // -- Server connection --

    async _checkServerConnection() {
        try {
            const response = await fetch(`${this.serverUrl}/api/images?page=1&per_page=1`);
            if (response.ok) {
                const data = await response.json();
                this.totalImages = data.total;
                this.useLocalServer = true;
                document.getElementById('folderLabel').textContent = `Images: ${this.totalImages}`;
                return;
            }
        } catch {
            // Server unreachable
        }

        this.useLocalServer = false;
        this.totalImages = 1000;
        document.getElementById('folderLabel').textContent = 'Demo Mode';
    }

    // -- Loading --

    async _loadInitialImages() {
        if (this.isLoading) return;
        this.isLoading = true;

        try {
            const images = this.useLocalServer
                ? await this._loadFromServer(0)
                : this._generateDemoImages(0, this.imagesPerPage);

            this.images = images;
            images.forEach(img => this.loadedIds.add(img.id));
            this.scroller.setItems(this.images);
            this.currentPage = 1;
            this._updateStats();
        } catch (err) {
            console.error('Failed to load images:', err);
        } finally {
            this.isLoading = false;
        }
    }

    async loadMoreImages() {
        if (this.isLoading || !this.hasMore()) return;
        this.isLoading = true;

        try {
            const images = this.useLocalServer
                ? await this._loadFromServer(this.currentPage)
                : this._generateDemoImages(this.currentPage * this.imagesPerPage, this.imagesPerPage);

            const newImages = [];
            for (const img of images) {
                if (!this.loadedIds.has(img.id)) {
                    this.images.push(img);
                    this.loadedIds.add(img.id);
                    newImages.push(img);
                }
            }

            if (newImages.length > 0) {
                this.scroller.addItems(newImages);
            }
            this.currentPage++;
            this._updateStats();
        } catch (err) {
            console.error('Failed to load more:', err);
        } finally {
            this.isLoading = false;
        }
    }

    hasMore() {
        return this.images.length < this.totalImages;
    }

    async _loadFromServer(page) {
        const sort = document.getElementById('sortBy').value;
        const params = new URLSearchParams({
            page: page + 1,
            per_page: this.imagesPerPage,
            sort,
        });

        const response = await fetch(`${this.serverUrl}/api/images?${params}`);
        if (!response.ok) throw new Error('Failed to fetch images');
        const data = await response.json();
        this.totalImages = data.total;

        return data.images.map(img => ({
            id: img.id,
            title: img.filename,
            thumbnail: `${this.serverUrl}/api/thumbnail/${img.id}`,
            full: `${this.serverUrl}/api/image/${img.id}`,
            url: `${this.serverUrl}/api/image/${img.id}`,
            date: img.modified,
            size: img.size,
            width: img.width,
            height: img.height,
        }));
    }

    _generateDemoImages(start, count) {
        const images = [];
        for (let i = 0; i < count; i++) {
            const idx = start + i;
            const w = 400 + Math.floor(Math.random() * 400);
            const h = 400 + Math.floor(Math.random() * 400);
            images.push({
                id: `demo-${idx}`,
                title: `Image ${idx + 1}`,
                thumbnail: `https://picsum.photos/${w}/${h}?random=${idx}`,
                full: `https://picsum.photos/${w}/${h}?random=${idx}`,
                url: `https://picsum.photos/${w}/${h}?random=${idx}`,
                date: new Date(Date.now() - Math.random() * 365 * 86400000).toISOString(),
                size: Math.floor(Math.random() * 5000) + 500,
                width: w,
                height: h,
            });
        }
        return images;
    }

    // -- Event listeners --

    _setupEventListeners() {
        document.getElementById('sortBy').addEventListener('change', () => {
            UrlState.write({ sort: document.getElementById('sortBy').value });
            this._resetAndReload();
        });

        document.getElementById('shuffleImages').addEventListener('click', () => {
            this._shuffle();
        });

        document.getElementById('toggleView').addEventListener('click', () => {
            if (this.viewer && this.viewer.isOpen) {
                this.closeViewer();
            } else if (this.images.length > 0) {
                this.openViewer(0);
            }
        });

        document.getElementById('closeViewer').addEventListener('click', () => {
            this.closeViewer();
        });

        // Zoom controls
        const zoomSlider = document.getElementById('zoomSlider');
        zoomSlider.value = this.zoomLevel;
        document.getElementById('zoomLevel').textContent = `${this.zoomLevel}px`;

        zoomSlider.addEventListener('input', (e) => {
            this.zoomLevel = parseInt(e.target.value, 10);
            this._applyZoom();
        });

        document.getElementById('zoomIn').addEventListener('click', () => this._zoom(20));
        document.getElementById('zoomOut').addEventListener('click', () => this._zoom(-20));

        document.querySelector('.grid-container').addEventListener('wheel', (e) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                this._zoom(e.deltaY > 0 ? -10 : 10);
            }
        }, { passive: false });

        // Keyboard navigation
        document.addEventListener('keydown', (e) => {
            if (this.viewer && this.viewer.isOpen) {
                if (e.key === 'ArrowRight' || e.key === 'j') this.viewer.navigate(1);
                else if (e.key === 'ArrowLeft' || e.key === 'k') this.viewer.navigate(-1);
                else if (e.key === 'Escape') this.closeViewer();
                else if (e.key === 'f') this.viewer.toggleFullscreen();
            }
        });

        // Folder input
        document.getElementById('folderInput').addEventListener('change', async (e) => {
            if (e.target.files.length > 0 && this.useLocalServer) {
                await fetch(`${this.serverUrl}/api/scan`);
                this._resetAndReload();
            }
        });

        // Browser back/forward
        window.addEventListener('popstate', () => {
            const state = UrlState.read();
            document.getElementById('sortBy').value = state.sort;
            if (state.imageId) {
                const idx = this.images.findIndex(img => img.id === state.imageId);
                if (idx >= 0) this.openViewer(idx);
            } else if (this.viewer && this.viewer.isOpen) {
                this.viewer.close();
            }
        });
    }

    // -- Zoom --

    _zoom(delta) {
        this.zoomLevel = Math.max(50, Math.min(500, this.zoomLevel + delta));
        document.getElementById('zoomSlider').value = this.zoomLevel;
        this._applyZoom();
    }

    _applyZoom() {
        document.getElementById('zoomLevel').textContent = `${this.zoomLevel}px`;
        if (this.scroller) {
            this.scroller.updateZoom(this.zoomLevel);
        }
        const viewArea = window.innerWidth * window.innerHeight;
        const tileArea = (this.zoomLevel + 10) ** 2;
        this.imagesPerPage = Math.min(200, Math.max(20, Math.floor(viewArea / tileArea * 2)));
    }

    // -- Actions --

    _resetAndReload() {
        this.currentPage = 0;
        this.images = [];
        this.loadedIds.clear();
        if (this.scroller) this.scroller.setItems([]);
        this._loadInitialImages();
    }

    _shuffle() {
        for (let i = this.images.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.images[i], this.images[j]] = [this.images[j], this.images[i]];
        }
        if (this.scroller) this.scroller.setItems(this.images);
    }

    _updateStats() {
        document.getElementById('totalImages').textContent = this.totalImages;
        document.getElementById('loadedImages').textContent = this.images.length;
    }

    // -- Viewer --

    openViewer(index) {
        if (!this.images[index]) return;
        this.viewer.open(this.images[index], index, this.images);
        UrlState.write({
            sort: document.getElementById('sortBy').value,
            imageId: this.images[index].id,
        });
    }

    closeViewer() {
        if (this.viewer) this.viewer.close();
    }
}

// Boot
document.addEventListener('DOMContentLoaded', () => {
    window.app = new App();
});
