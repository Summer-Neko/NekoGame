// Limit large animated WebPs to one asynchronous frame in flight. Keep the
// current frame while hidden and discard the decoder when leaving the page.
async function animatedPoster(url, signal) {
    const response = await fetch(url, {signal});
    if (!response.ok) return null;
    const bytes = await response.arrayBuffer();
    const header = new Uint8Array(bytes);
    if (String.fromCharCode(...header.slice(12,16)) !== 'VP8X' || !(header[20] & 2) || signal.aborted) return null;
    const decoder = new ImageDecoder({type:'image/webp', data:bytes, transfer:[bytes]});
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden','true');
    const context = canvas.getContext('2d');
    let timer, visible = false, busy = false, stopped = false, index = 0, loops = 0;
    const observer = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        schedule();
    });
    function dispose() {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        observer.disconnect();
        document.removeEventListener('visibilitychange', resume);
        signal.removeEventListener('abort', dispose);
        decoder.close();
    }
    function resume() { schedule(); }
    function schedule(wait = 0) {
        clearTimeout(timer);
        if (!stopped && visible && !document.hidden && !busy) {
            timer = setTimeout(() => draw().catch(dispose), wait);
        }
    }
    async function draw() {
        busy = true;
        const started = performance.now();
        const { image } = await decoder.decode({frameIndex:index});
        let delay;
        try {
            if (stopped) return;
            if (!index && !loops) {
                canvas.width = image.displayWidth;
                canvas.height = image.displayHeight;
                context.globalCompositeOperation = 'copy';
            }
            context.drawImage(image,0,0);
            delay = Math.max(16, (image.duration || 100000) / 1000);
        } finally { image.close(); }
        const track = decoder.tracks.selectedTrack;
        if (++index >= track.frameCount) {
            if (decoder.complete && ++loops > track.repetitionCount) return dispose();
            index = 0;
        }
        busy = false;
        schedule(Math.max(0,delay - (performance.now()-started)));
    }
    signal.addEventListener('abort', dispose, {once:true});
    try {
        await decoder.tracks.ready;
        if (stopped) return null;
        await draw();
        if (!stopped) {
            observer.observe(canvas);
            document.addEventListener('visibilitychange',resume);
        }
        return canvas;
    } catch (error) {
        if (!stopped) dispose();
        throw error;
    }
}

async function loadPoster(src, fallback, signal) {
    if (src && /\.webp$/i.test(src) && window.ImageDecoder && !signal.aborted) {
        try {
            const animated = await animatedPoster(src, signal);
            if (animated) return animated;
        } catch { /* Fall back to the native image element for unsupported files. */ }
    }
    for (const file of new Set([src, fallback])) {
        if (signal.aborted) return null;
        if (!file) continue;
        const image = new Image();
        image.alt = '';
        image.draggable = false;
        image.decoding = 'async';
        image.dataset.fallback = String(file === fallback);
        image.src = file;
        try {
            await image.decode();
            return image;
        } catch { /* Try the bundled cover. */ }
    }
    return null;
}
