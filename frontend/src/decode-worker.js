// Web Worker: decodes base64-encoded JPEG strings into objectURLs off the main thread.
// Messages in:  { id, base64 } or [{ id, base64 }, ...]
// Messages out: { id, objectUrl }

self.onmessage = function (e) {
  const items = Array.isArray(e.data) ? e.data : [e.data];
  for (const item of items) {
    try {
      const binary = atob(item.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'image/jpeg' });
      const objectUrl = URL.createObjectURL(blob);
      self.postMessage({ id: item.id, objectUrl });
    } catch (err) {
      self.postMessage({ id: item.id, error: err.message });
    }
  }
};
