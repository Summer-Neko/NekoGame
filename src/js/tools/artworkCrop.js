window.NekoArtworkCrop = (() => {
    function parse(value) {
        if (!value) return {};
        if (typeof value === 'object') return value;
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }
    function normalize(value) {
        if (!value || typeof value !== 'object') return null;
        let x = Number(value.x), y = Number(value.y), w = Number(value.w), h = Number(value.h);
        if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return null;
        x = Math.max(0, Math.min(1, x));
        y = Math.max(0, Math.min(1, y));
        w = Math.max(0.000001, Math.min(1 - x, w));
        h = Math.max(0.000001, Math.min(1 - y, h));
        const round = number => Math.round(number * 1e6) / 1e6;
        x = round(x); y = round(y); w = round(w); h = round(h);
        w = Math.min(w, 1 - x);
        h = Math.min(h, 1 - y);
        return w > 0 && h > 0 ? { x, y, w, h } : null;
    }
    function get(value, field) {
        return normalize(parse(value)[field]);
    }
    function viewBox(crop) {
        if (!crop) return '';
        const top = (crop.y * 100).toFixed(4);
        const right = ((1 - crop.x - crop.w) * 100).toFixed(4);
        const bottom = ((1 - crop.y - crop.h) * 100).toFixed(4);
        const left = (crop.x * 100).toFixed(4);
        return `inset(${top}% ${right}% ${bottom}% ${left}%)`;
    }
    function applyCrop(element, crop) {
        if (!element?.style) return;
        element.style.objectViewBox = crop ? viewBox(crop) : '';
    }
    function apply(element, value, field) {
        applyCrop(element, get(value, field));
    }
    function background(element, crop) {
        if (!element?.style) return;
        if (!crop || (crop.w >= 0.999 && crop.h >= 0.999)) {
            element.style.backgroundSize = '';
            element.style.backgroundPosition = '';
            return;
        }
        element.style.backgroundSize = (100 / crop.w) + '% auto';
        const x = crop.w >= 0.999 ? 0 : crop.x / (1 - crop.w) * 100;
        const y = crop.h >= 0.999 ? 0 : crop.y / (1 - crop.h) * 100;
        element.style.backgroundPosition = x.toFixed(4) + '% ' + y.toFixed(4) + '%';
    }
    return { parse, normalize, get, viewBox, apply, applyCrop, background };
})();
