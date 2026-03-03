// Optimized Image Loader with Priority Queue
class OptimizedImageLoader {
    constructor() {
        this.loadQueue = [];
        this.activeLoads = 0;
        this.maxConcurrent = 6; // Browser connection limit
        this.imageCache = new Map();
        this.batchRequester = null;
        this.initBatchRequester();
    }
    
    initBatchRequester() {
        this.batchRequester = new BatchImageRequester();
    }
    
    async loadImage(url, priority = 0, isThumbnail = false) {
        // Check cache first
        if (this.imageCache.has(url)) {
            return this.imageCache.get(url);
        }
        
        // For thumbnails, try batch loading
        if (isThumbnail && url.includes('/api/thumbnail/')) {
            const imageId = this.extractImageId(url);
            if (imageId) {
                return this.batchRequester.requestThumbnail(imageId);
            }
        }
        
        return new Promise((resolve, reject) => {
            const id = Math.random().toString(36);
            this.loadQueue.push({ id, url, priority, resolve, reject });
            this.loadQueue.sort((a, b) => b.priority - a.priority);
            this.processQueue();
        });
    }
    
    extractImageId(url) {
        const match = url.match(/\/api\/thumbnail\/([^?]+)/);
        return match ? match[1] : null;
    }
    
    processQueue() {
        while (this.activeLoads < this.maxConcurrent && this.loadQueue.length > 0) {
            const item = this.loadQueue.shift();
            this.activeLoads++;
            
            this.loadImageAsync(item).then(url => {
                this.activeLoads--;
                this.imageCache.set(item.url, url);
                item.resolve(url);
                this.processQueue();
            }).catch(error => {
                this.activeLoads--;
                item.reject(error);
                this.processQueue();
            });
        }
    }
    
    async loadImageAsync(item) {
        const img = new Image();
        return new Promise((resolve, reject) => {
            img.onload = () => resolve(item.url);
            img.onerror = () => reject(new Error('Failed to load image'));
            img.src = item.url;
        });
    }
    
    clearCache() {
        this.imageCache.clear();
    }
}

// Batch Image Requester
class BatchImageRequester {
    constructor(batchSize = 20, delay = 50) {
        this.batchSize = batchSize;
        this.delay = delay;
        this.pendingRequests = [];
        this.timer = null;
        this.cache = new Map();
    }
    
    requestThumbnail(imageId, size = 'medium') {
        // Check cache
        const cacheKey = `${imageId}_${size}`;
        if (this.cache.has(cacheKey)) {
            return Promise.resolve(this.cache.get(cacheKey));
        }
        
        return new Promise((resolve, reject) => {
            this.pendingRequests.push({ imageId, size, resolve, reject, cacheKey });
            
            if (this.pendingRequests.length >= this.batchSize) {
                this.flush();
            } else {
                this.scheduleFlush();
            }
        });
    }
    
    scheduleFlush() {
        if (this.timer) return;
        
        this.timer = setTimeout(() => {
            this.flush();
        }, this.delay);
    }
    
    async flush() {
        if (this.pendingRequests.length === 0) return;

        const batch = this.pendingRequests.splice(0, this.batchSize);
        this.timer = null;

        try {
            const ids = batch.map(req => req.imageId);

            const response = await fetch('/api/thumbnails/batch', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ids })
            });

            if (!response.ok) {
                throw new Error('Batch request failed');
            }

            const results = await response.json();

            // Resolve individual promises
            batch.forEach(req => {
                const base64 = results.thumbnails && results.thumbnails[req.imageId];
                if (base64) {
                    const url = `data:image/jpeg;base64,${base64}`;
                    this.cache.set(req.cacheKey, url);
                    req.resolve(url);
                } else {
                    // Fallback to individual request
                    const fallbackUrl = `/api/thumbnail/${req.imageId}`;
                    this.cache.set(req.cacheKey, fallbackUrl);
                    req.resolve(fallbackUrl);
                }
            });
        } catch (error) {
            // Fallback to individual requests
            batch.forEach(req => {
                const fallbackUrl = `/api/thumbnail/${req.imageId}`;
                this.cache.set(req.cacheKey, fallbackUrl);
                req.resolve(fallbackUrl);
            });
        }

        // Process remaining requests
        if (this.pendingRequests.length > 0) {
            this.scheduleFlush();
        }
    }
}

// Virtual Scroller for handling large image grids
class VirtualScroller {
    constructor(container, archive) {
        this.container = container;
        this.archive = archive;
        this.items = [];
        this.visibleRange = { start: 0, end: 0 };
        this.scrollTop = 0;
        this.itemSize = 150; // Default size
        this.gap = 10;
        this.buffer = 3; // Rows to render outside viewport
        this.imageLoader = new OptimizedImageLoader();
        
        this.setupContainer();
        this.attachListeners();
    }
    
    setupContainer() {
        // Create the structure
        this.viewport = document.createElement('div');
        this.viewport.className = 'virtual-viewport';
        this.viewport.style.cssText = `
            position: relative;
            overflow-y: auto;
            height: 100%;
            width: 100%;
        `;
        
        this.content = document.createElement('div');
        this.content.className = 'virtual-content';
        this.content.style.position = 'relative';
        this.content.style.width = '100%';
        
        // Clear and setup container
        this.container.innerHTML = '';
        this.viewport.appendChild(this.content);
        this.container.appendChild(this.viewport);
    }
    
    attachListeners() {
        let scrollTimeout;

        this.viewport.addEventListener('scroll', () => {
            this.scrollTop = this.viewport.scrollTop;

            clearTimeout(scrollTimeout);
            scrollTimeout = setTimeout(() => {
                this.updateVisibleItems();
            }, 16);
        });

        // IntersectionObserver for infinite scroll load-more
        this.loadMoreSentinel = document.createElement('div');
        this.loadMoreSentinel.className = 'load-more-sentinel';
        this.loadMoreSentinel.style.height = '1px';
        this.loadMoreObserver = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting && this.archive.hasMore() && !this.archive.isLoading) {
                this.archive.loadMoreImages();
            }
        }, { root: this.viewport, rootMargin: '200px' });
        
        // Handle resize
        const resizeObserver = new ResizeObserver(() => {
            this.updateLayout();
        });
        resizeObserver.observe(this.viewport);
        
        // Handle clicks
        this.content.addEventListener('click', (e) => {
            const tile = e.target.closest('.image-tile');
            if (tile) {
                const index = parseInt(tile.dataset.index);
                this.archive.openViewer(index);
            }
        });
    }
    
    setItems(items) {
        this.items = items;
        this.updateLayout();
        this.updateVisibleItems();
    }
    
    addItems(newItems) {
        this.items = [...this.items, ...newItems];
        this.updateLayout();
        this.updateVisibleItems();
    }
    
    updateLayout() {
        const viewportWidth = this.viewport.clientWidth;
        this.itemsPerRow = Math.floor(viewportWidth / (this.itemSize + this.gap));
        
        if (this.itemsPerRow < 1) this.itemsPerRow = 1;
        
        this.totalRows = Math.ceil(this.items.length / this.itemsPerRow);
        
        // Set total content height
        const totalHeight = this.totalRows * (this.itemSize + this.gap) + 100; // Extra space for loader
        this.content.style.height = `${totalHeight}px`;
    }
    
    updateVisibleItems() {
        const viewportHeight = this.viewport.clientHeight;
        
        // Calculate visible rows with buffer
        const rowHeight = this.itemSize + this.gap;
        const startRow = Math.max(0, Math.floor(this.scrollTop / rowHeight) - this.buffer);
        const endRow = Math.min(
            this.totalRows,
            Math.ceil((this.scrollTop + viewportHeight) / rowHeight) + this.buffer
        );
        
        const startIndex = startRow * this.itemsPerRow;
        const endIndex = Math.min(this.items.length, endRow * this.itemsPerRow);
        
        // Only update if range changed significantly
        if (Math.abs(startIndex - this.visibleRange.start) < this.itemsPerRow && 
            Math.abs(endIndex - this.visibleRange.end) < this.itemsPerRow) {
            return;
        }
        
        this.visibleRange = { start: startIndex, end: endIndex };
        this.renderVisibleItems();
    }
    
    renderVisibleItems() {
        // AIDEV-NOTE: bug-fix-tile-reuse; don't reuse tiles, recreate for correct index mapping
        // Use Document Fragment for better performance
        const fragment = document.createDocumentFragment();

        // Clear content (we'll recreate all tiles for simplicity and correctness)
        this.content.innerHTML = '';

        // Render visible items
        for (let i = this.visibleRange.start; i < this.visibleRange.end; i++) {
            const item = this.items[i];
            if (!item) continue;

            // Always create new tile to ensure correct index mapping
            const tile = this.createTile(item, i);

            // Position tile
            const row = Math.floor(i / this.itemsPerRow);
            const col = i % this.itemsPerRow;

            tile.style.cssText = `
                position: absolute;
                top: ${row * (this.itemSize + this.gap)}px;
                left: ${col * (this.itemSize + this.gap)}px;
                width: ${this.itemSize}px;
                height: ${this.itemSize}px;
            `;

            fragment.appendChild(tile);
        }
        
        // Add loader and sentinel at the end if more items available
        if (this.archive.hasMore()) {
            const loader = this.createLoader();
            const lastRow = Math.ceil(this.items.length / this.itemsPerRow);
            loader.style.cssText = `
                position: absolute;
                top: ${lastRow * (this.itemSize + this.gap)}px;
                left: 0;
                right: 0;
                height: 50px;
            `;
            fragment.appendChild(loader);
        }

        this.content.appendChild(fragment);

        // Attach sentinel for IntersectionObserver load-more
        this.loadMoreObserver.disconnect();
        if (this.archive.hasMore()) {
            this.content.appendChild(this.loadMoreSentinel);
            this.loadMoreObserver.observe(this.loadMoreSentinel);
        }
    }
    
    createTile(item, index) {
        const tile = document.createElement('div');
        tile.className = 'image-tile virtual-tile';
        tile.dataset.index = index;
        tile.dataset.id = item.id;
        
        // Create image with loading placeholder
        const img = document.createElement('img');
        img.className = 'tile-image';
        img.alt = item.title || 'Image';
        img.loading = 'lazy';
        img.decoding = 'async';
        
        // Calculate priority based on position
        const priority = Math.max(0, 10 - Math.floor(index / this.itemsPerRow));
        
        // Load image with priority
        this.imageLoader.loadImage(item.thumbnail, priority, true)
            .then(url => {
                img.src = url;
                tile.classList.add('loaded');
            })
            .catch(error => {
                console.error('Failed to load thumbnail:', error);
                tile.classList.add('error');
            });
        
        // Add info if zoom level permits
        if (this.itemSize > 100) {
            const info = document.createElement('div');
            info.className = 'tile-info';
            info.innerHTML = `
                <h4>${item.title || 'Untitled'}</h4>
                ${this.itemSize > 150 ? `<p>${item.date || ''}</p>` : ''}
            `;
            tile.appendChild(info);
        }
        
        tile.appendChild(img);
        return tile;
    }
    
    createLoader() {
        const loader = document.createElement('div');
        loader.className = 'loader-container';
        loader.innerHTML = '<div class="loader active">Loading more images...</div>';
        return loader;
    }
    
    updateZoom(size) {
        this.itemSize = size;
        this.gap = Math.max(2, Math.floor(size / 10));
        this.updateLayout();
        this.updateVisibleItems();
    }
    
    scrollToTop() {
        this.viewport.scrollTop = 0;
    }
}

// Main Application with Optimizations
class OptimizedImageArchive {
    constructor() {
        this.images = [];
        this.loadedImages = new Set();
        this.currentPage = 0;
        this.imagesPerPage = 50;
        this.totalImages = 0;
        this.isLoading = false;
        this.viewMode = 'grid';
        this.useLocalServer = true;
        this.serverUrl = window.location.origin.includes('file://') 
            ? 'http://localhost:8000' 
            : window.location.origin;
        this.currentFolder = null;
        this.zoomLevel = 150;
        this.zoomMin = 50;
        this.zoomMax = 400;
        this.zoomStep = 10;
        this.virtualScroller = null;
        
        this.init();
    }
    
    async init() {
        this.restoreUrlState();
        this.setupEventListeners();
        this.setupZoomControls();
        await this.checkServerConnection();
        this.initVirtualScroller();
        await this.loadInitialImages();
    }

    restoreUrlState() {
        const params = new URLSearchParams(window.location.search);
        const sort = params.get('sort');
        if (sort) {
            const sortEl = document.getElementById('sortBy');
            if (sortEl) sortEl.value = sort;
        }
    }

    pushUrlState() {
        const sort = document.getElementById('sortBy').value;
        const params = new URLSearchParams();
        if (sort && sort !== 'name') params.set('sort', sort);
        const qs = params.toString();
        const url = qs ? `?${qs}` : window.location.pathname;
        history.replaceState(null, '', url);
    }
    
    initVirtualScroller() {
        const gridContainer = document.querySelector('.grid-container');
        this.virtualScroller = new VirtualScroller(gridContainer, this);
        this.virtualScroller.updateZoom(this.zoomLevel);
    }
    
    async checkServerConnection() {
        try {
            const response = await fetch(`${this.serverUrl}/api/images?page=1&per_page=1`);
            if (response.ok) {
                const data = await response.json();
                this.totalImages = data.total;
                this.useLocalServer = true;

                document.getElementById('folderLabel').textContent =
                    `Images: ${this.totalImages}`;

                console.log('Connected to server. Found', this.totalImages, 'images');
                return true;
            }
        } catch (error) {
            console.error('Server not available:', error);
        }

        this.useLocalServer = false;
        this.totalImages = 1000; // Demo mode
        document.getElementById('folderLabel').textContent = 'Demo Mode';
        return false;
    }
    
    async loadInitialImages() {
        if (this.isLoading) return;
        
        this.isLoading = true;
        
        try {
            const images = this.useLocalServer 
                ? await this.loadFromServer(0)
                : this.generateDemoImages(0, this.imagesPerPage);
            
            this.images = images;
            images.forEach(img => this.loadedImages.add(img.id));
            
            // Set items in virtual scroller
            this.virtualScroller.setItems(this.images);
            
            this.currentPage = 1;
            this.updateStats();
        } catch (error) {
            console.error('Failed to load images:', error);
        } finally {
            this.isLoading = false;
        }
    }
    
    async loadMoreImages() {
        if (this.isLoading || !this.hasMore()) return;
        
        this.isLoading = true;
        
        try {
            const images = this.useLocalServer
                ? await this.loadFromServer(this.currentPage)
                : this.generateDemoImages(
                    this.currentPage * this.imagesPerPage,
                    this.imagesPerPage
                );
            
            images.forEach(img => {
                if (!this.loadedImages.has(img.id)) {
                    this.images.push(img);
                    this.loadedImages.add(img.id);
                }
            });
            
            // Add items to virtual scroller
            this.virtualScroller.addItems(images);
            
            this.currentPage++;
            this.updateStats();
        } catch (error) {
            console.error('Failed to load more images:', error);
        } finally {
            this.isLoading = false;
        }
    }
    
    async loadFromServer(page) {
        const params = new URLSearchParams({
            page: page + 1, // API is 1-indexed, internal page counter is 0-indexed
            per_page: this.imagesPerPage,
            sort: document.getElementById('sortBy').value
        });

        const response = await fetch(`${this.serverUrl}/api/images?${params}`);
        if (!response.ok) throw new Error('Failed to fetch images');

        const data = await response.json();
        this.totalImages = data.total;

        return data.images.map(img => ({
            id: img.id,
            title: img.filename,
            thumbnail: `${this.serverUrl}/api/thumbnail/${img.id}`,
            full: `${this.serverUrl}/api/thumbnail/${img.id}`,
            url: `${this.serverUrl}/api/thumbnail/${img.id}`,
            date: img.modified,
            size: img.size,
            width: img.width,
            height: img.height
        }));
    }
    
    generateDemoImages(start, count) {
        const images = [];
        const categories = ['nature', 'city', 'abstract', 'animals', 'food'];
        
        for (let i = 0; i < count; i++) {
            const index = start + i;
            const width = 400 + Math.floor(Math.random() * 400);
            const height = 400 + Math.floor(Math.random() * 400);
            const category = categories[Math.floor(Math.random() * categories.length)];
            
            images.push({
                id: `demo-${index}`,
                title: `Image ${index + 1}`,
                thumbnail: `https://picsum.photos/${width}/${height}?random=${index}`,
                full: `https://picsum.photos/${width}/${height}?random=${index}`,
                url: `https://picsum.photos/${width}/${height}?random=${index}`,
                date: new Date(Date.now() - Math.random() * 365 * 24 * 60 * 60 * 1000).toISOString(),
                size: Math.floor(Math.random() * 5000) + 500,
                category: category,
                width: width,
                height: height
            });
        }
        
        return images;
    }
    
    hasMore() {
        return this.images.length < this.totalImages;
    }
    
    setupEventListeners() {
        // Sort
        document.getElementById('sortBy').addEventListener('change', () => {
            this.pushUrlState();
            this.resetAndReload();
        });
        
        // Toggle view
        document.getElementById('toggleView').addEventListener('click', () => {
            this.toggleView();
        });
        
        // Shuffle
        document.getElementById('shuffleImages').addEventListener('click', () => {
            this.shuffleImages();
        });
        
        // Close viewer
        document.getElementById('closeViewer').addEventListener('click', () => {
            this.closeViewer();
        });
        
        // Keyboard navigation
        document.addEventListener('keydown', (e) => {
            if (this.viewMode === 'viewer') {
                if (e.key === 'ArrowRight' || e.key === 'j') {
                    this.navigateViewer(1);
                } else if (e.key === 'ArrowLeft' || e.key === 'k') {
                    this.navigateViewer(-1);
                } else if (e.key === 'Escape') {
                    this.closeViewer();
                } else if (e.key === 'f') {
                    const el = document.getElementById('openseadragon-viewer');
                    if (document.fullscreenElement) {
                        document.exitFullscreen();
                    } else {
                        el.requestFullscreen();
                    }
                }
            }
        });
        
        // Folder input
        document.getElementById('folderInput').addEventListener('change', async (e) => {
            const files = Array.from(e.target.files);
            if (files.length > 0 && this.useLocalServer) {
                await fetch(`${this.serverUrl}/api/scan`);
                this.resetAndReload();
            }
        });
    }
    
    setupZoomControls() {
        const zoomSlider = document.getElementById('zoomSlider');
        const zoomIn = document.getElementById('zoomIn');
        const zoomOut = document.getElementById('zoomOut');
        
        zoomSlider.value = this.zoomLevel;
        document.getElementById('zoomLevel').textContent = `${this.zoomLevel}px`;
        
        zoomSlider.addEventListener('input', (e) => {
            this.zoomLevel = parseInt(e.target.value);
            this.applyZoom();
        });
        
        zoomIn.addEventListener('click', () => {
            this.zoom(this.zoomStep * 2);
        });
        
        zoomOut.addEventListener('click', () => {
            this.zoom(-this.zoomStep * 2);
        });
        
        // Mouse wheel zoom
        document.querySelector('.grid-container').addEventListener('wheel', (e) => {
            if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const delta = e.deltaY > 0 ? -10 : 10;
                this.zoom(delta);
            }
        }, { passive: false });
    }
    
    zoom(delta) {
        this.zoomLevel = Math.max(this.zoomMin, Math.min(this.zoomMax, this.zoomLevel + delta));
        this.applyZoom();
    }
    
    applyZoom() {
        document.getElementById('zoomSlider').value = this.zoomLevel;
        document.getElementById('zoomLevel').textContent = `${this.zoomLevel}px`;
        
        if (this.virtualScroller) {
            this.virtualScroller.updateZoom(this.zoomLevel);
        }
        
        // Adjust images per page based on zoom
        const viewportArea = window.innerWidth * window.innerHeight;
        const tileArea = (this.zoomLevel + 10) * (this.zoomLevel + 10);
        this.imagesPerPage = Math.min(200, Math.max(20, Math.floor(viewportArea / tileArea * 2)));
    }
    
    resetAndReload() {
        this.currentPage = 0;
        this.images = [];
        this.loadedImages.clear();
        
        if (this.virtualScroller) {
            this.virtualScroller.setItems([]);
        }
        
        this.loadInitialImages();
    }
    
    shuffleImages() {
        for (let i = this.images.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [this.images[i], this.images[j]] = [this.images[j], this.images[i]];
        }
        
        if (this.virtualScroller) {
            this.virtualScroller.setItems(this.images);
        }
    }
    
    openViewer(index) {
        if (!this.images[index]) return;

        this.currentViewerIndex = index;
        this.viewMode = 'viewer';

        const image = this.images[index];
        const viewerContainer = document.getElementById('viewerContainer');
        const gridView = document.getElementById('gridView');

        viewerContainer.style.display = 'block';
        gridView.style.display = 'none';

        document.getElementById('imageInfo').textContent =
            `${image.title} • ${image.width || '?'}×${image.height || '?'}px`;

        const imageUrl = image.full || image.url;

        // Initialize OpenSeadragon viewer with progressive JPEG support
        if (!this.viewer) {
            this.viewer = OpenSeadragon({
                id: 'openseadragon-viewer',
                prefixUrl: 'https://cdn.jsdelivr.net/npm/openseadragon@4.1.0/build/openseadragon/images/',
                tileSources: {
                    type: 'image',
                    url: imageUrl,
                    buildPyramid: false  // Don't build pyramid for progressive JPEGs
                },
                // Progressive loading options
                immediateRender: true,
                placeholderFillStyle: '#f0f0f0',
                smoothTileEdgesMinZoom: 1.1
            });
        } else {
            this.viewer.open({
                type: 'image',
                url: imageUrl,
                buildPyramid: false
            });
        }

        // Preload adjacent images with progressive versions
        this.preloadAdjacentImages(index);
    }
    
    preloadAdjacentImages(index) {
        const preloadCount = 2;
        const preloadImages = [];

        for (let i = Math.max(0, index - preloadCount);
             i <= Math.min(this.images.length - 1, index + preloadCount);
             i++) {
            if (i !== index && this.images[i]) {
                const img = new Image();
                img.src = this.images[i].full || this.images[i].url;
                preloadImages.push(img);
            }
        }
    }
    
    navigateViewer(direction) {
        const newIndex = this.currentViewerIndex + direction;
        
        if (newIndex >= 0 && newIndex < this.images.length) {
            this.openViewer(newIndex);
        } else if (newIndex >= this.images.length && this.hasMore()) {
            this.loadMoreImages().then(() => {
                if (this.images[newIndex]) {
                    this.openViewer(newIndex);
                }
            });
        }
    }
    
    closeViewer() {
        this.viewMode = 'grid';
        document.getElementById('viewerContainer').style.display = 'none';
        document.getElementById('gridView').style.display = 'block';
        
        if (this.viewer) {
            this.viewer.close();
        }
    }
    
    toggleView() {
        if (this.viewMode === 'grid') {
            if (this.images.length > 0) {
                this.openViewer(0);
            }
        } else {
            this.closeViewer();
        }
    }
    
    updateStats() {
        document.getElementById('totalImages').textContent = this.totalImages;
        document.getElementById('loadedImages').textContent = this.images.length;
    }
}

// Service Worker cache management utilities
class CacheManager {
    static async clearCache() {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            const messageChannel = new MessageChannel();

            return new Promise((resolve) => {
                messageChannel.port1.onmessage = (event) => {
                    console.log('Cache cleared:', event.data);
                    resolve(event.data);
                };

                navigator.serviceWorker.controller.postMessage(
                    { action: 'clearCache' },
                    [messageChannel.port2]
                );
            });
        }
    }

    static async getCacheSize() {
        if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
            const messageChannel = new MessageChannel();

            return new Promise((resolve) => {
                messageChannel.port1.onmessage = (event) => {
                    const sizeInMB = (event.data.size / 1024 / 1024).toFixed(2);
                    console.log(`Cache size: ${sizeInMB} MB`);
                    resolve(event.data.size);
                };

                navigator.serviceWorker.controller.postMessage(
                    { action: 'getCacheSize' },
                    [messageChannel.port2]
                );
            });
        }
        return 0;
    }
}

// Initialize the application
document.addEventListener('DOMContentLoaded', () => {
    window.archive = new OptimizedImageArchive();
    window.cacheManager = CacheManager;

    // Add performance monitoring
    if ('performance' in window && 'memory' in performance) {
        setInterval(() => {
            const used = performance.memory.usedJSHeapSize / 1048576;
            const limit = performance.memory.jsHeapSizeLimit / 1048576;
            console.log(`Memory: ${used.toFixed(1)}MB / ${limit.toFixed(1)}MB`);
        }, 10000);
    }

    // Monitor cache size periodically
    setInterval(async () => {
        if (window.cacheManager) {
            await CacheManager.getCacheSize();
        }
    }, 30000); // Check every 30 seconds
});