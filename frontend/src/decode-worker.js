// Web Worker for decoding base64 thumbnail data off the main thread.
// Protocol:
//   Main -> Worker: { type: "decode", requestId, thumbnails: { [id]: base64String } }
//   Worker -> Main: { type: "decoded", requestId, results: { [id]: Blob } }

self.addEventListener('message', (e) => {
    const { type, requestId, thumbnails } = e.data;
    if (type !== 'decode') return;

    const results = {};
    for (const [id, base64] of Object.entries(thumbnails)) {
        try {
            const binary = atob(base64);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) {
                bytes[i] = binary.charCodeAt(i);
            }
            results[id] = new Blob([bytes], { type: 'image/jpeg' });
        } catch (err) {
            // Skip failed decodes; the loader will fall back to direct URL
        }
    }

    self.postMessage({ type: 'decoded', requestId, results });
});
