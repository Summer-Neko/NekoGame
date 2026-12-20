// Keep records usable without art. Fetch only when a thumbnail or month comes into view.
const drawArt = (() => {
    const ranks = { zzz: 4, genshin: 5, starRail: 5, wuWa: 5, silver: 5 };

    const assets = new Map();
    function load(game, name, kind) {
        const key = JSON.stringify([game, name, kind]);
        if (assets.has(key)) return assets.get(key);
        // A thumbnail can be reused across snapshots. Recheck the index on long-running sessions.
        const job = window.electronAPI.invoke('gacha-art', game, name, kind).then(asset => {
            if (!asset || asset.fallback) assets.delete(key);
            return asset;
        }, () => { assets.delete(key); return null; });
        assets.set(key, job);
        window.setTimeout?.(() => { if (assets.get(key) === job) assets.delete(key); }, 86400000);
        return job;
    }
    function bangbooId(game, draw) {
        const id = String(draw?.record?.item_id || '');
        return game === 'zzz' && /^5[34]\d{3}$/.test(id) ? id : null;
    }
    function eligible(game, draw) {
        if (!draw?.record?.name || !Object.hasOwn(ranks, game)) return false;
        if (draw.rank === ranks[game] || bangbooId(game, draw)) return true;
        return /角色|代理人|邦布|bangboo|共鸣者|共鳴者|character|resonator|agent|动机|動機|音擎|光锥|光錐|武器|weapon|light cone|w-engine|motive/i.test(draw.record.item_type || draw.record.resource_type || '');
    }
    function crop(url) {
        // Remielle's source texture has a reflected strip along its upper edge.
        return url?.endsWith('/zzz-67-avatar-crop.webp') ? .65 : 1;
    }
    function picture(game, draw, kind) {
        const name = bangbooId(game, draw) || draw?.record?.name;
        if (!eligible(game, draw)) return null;
        const img = new Image();
        img.alt = '';
        img.className = kind === 'banner' ? 'draw-portrait' : 'draw-avatar';
        img.decoding = 'async';
        img.onload = () => img.classList.add('ready');
        const key = JSON.stringify([game,name,kind]);
        let retried = false;
        img.onerror = () => {
            assets.delete(key);
            img.classList.remove('ready');
            if (retried || !img.isConnected) return;
            retried = true;
            void show();
        };
        async function show() {
            try {
                const asset = await load(game, name, kind);
                const url = kind === 'banner' ? asset?.url : asset;
                if (asset?.focus) {
                    const [x, y, height] = asset.focus;
                    img.style.height = height + 'px';
                    img.style.transform = 'translate(-' + x + '%, -' + y + '%)';
                }
                if (url) {
                    if (kind === 'banner') img.classList?.toggle('portrait-fallback', !!asset?.fallback);
                    if (kind === 'avatar' && crop(url) !== 1) img.classList.add('crop-inset');
                    img.src = url;
                }
            } catch {
                img.classList.remove('ready');
            }
        }
        img.reloadArt = show;
        // A hidden avatar or an image without intrinsic dimensions cannot intersect.
        // Observe the chip/row instead, after the caller has built its container.
        if (assets.has(key)) show();
        else {
            const observer = new IntersectionObserver(entries => {
                if (!entries.some(entry => entry.isIntersecting)) return;
                if (img.src) return observer.disconnect();
                return show().then(() => { if (img.src) observer.disconnect(); });
            }, { rootMargin: '220px' });
            if (typeof queueMicrotask === 'function') {
                queueMicrotask(() => {
                    if (!img.exporting && img.parentElement) observer.observe(img.closest('.draw-month, .draw-chip, .pool-history-row') || img.parentElement);
                });
            } else observer.observe(img);
        }
        return img;
    }

    return {
        load, crop, eligible,
        invalidate: () => {
            assets.clear();
            document.querySelectorAll('img.draw-portrait:not(.ready),img.draw-portrait.portrait-fallback,img.draw-avatar:not(.ready)').forEach(img => img.reloadArt?.());
        },
        avatar: (game, draw) => picture(game, draw, 'avatar'),
        banner: (game, draw) => picture(game, draw, 'banner')
    };
})();
