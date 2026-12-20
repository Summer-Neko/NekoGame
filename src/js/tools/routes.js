const routeScripts = new Map();
const routePages = new Map();
const routeSheets = new Map();

// Only immutable, packaged resources are shared. Account data and listeners stay per visit.
async function cachedResource(cache, url, read) {
    if (!cache.has(url)) cache.set(url, fetch(url).then(response => {
        if (!response.ok) throw new Error('页面资源加载失败 (' + response.status + ')');
        return response.text();
    }).then(read).catch(error => {
        cache.delete(url);
        throw error;
    }));
    return cache.get(url);
}

function loadRouteScript(name) {
    if (!routeScripts.has(name)) {
        const script = document.createElement('script');
        script.src = `js/${name}.js`;
        const loaded = new Promise((resolve, reject) => {
            script.onload = resolve;
            script.onerror = () => {
                script.remove();
                routeScripts.delete(name);
                reject(new Error('页面脚本加载失败'));
            };
        });
        routeScripts.set(name, loaded);
        document.head.appendChild(script);
    }
    return routeScripts.get(name);
}

// Parse sheets off-screen. Changing a <link> media attribute on activation
// can defer its first style calculation by a frame in Chromium.
async function prepareRouteStyles(root, signal) {
    const links = [...root.querySelectorAll('link[rel="stylesheet"]')];
    const sheets = await Promise.all(links.map(async link => {
        const url = link.href;
        link.remove();
        return cachedResource(routeSheets, url, css => new CSSStyleSheet({baseURL:url}).replace(css));
    }));
    return () => {
        document.adoptedStyleSheets.push(...sheets);
        signal.addEventListener('abort', () => {
            document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => !sheets.includes(sheet));
        }, { once: true });
    };
}

function fadePageIn(element) {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        element.animate([{ opacity: .28, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }], { duration: 155, easing: 'ease-out' });
    }
}

function createRouteOutlet(outlet, prefix = '', parentSignal) {
    let active;
    let pending;

    function cancelPending() {
        pending?.controller.abort();
        pending = undefined;
    }

    function removeActive() {
        if (!active) return;
        active.element.remove();
        active.controller.abort();
        NekoCharts.disposeWithin(active.element);
        active = undefined;
    }

    function clear() {
        cancelPending();
        removeActive();
        outlet.replaceChildren();
        outlet.removeAttribute('aria-busy');
    }
    parentSignal?.addEventListener('abort', clear, { once: true });

    async function open(name, onMount, context) {
        if (pending?.name === name) return true;
        cancelPending();
        if (active?.name === name) {
            outlet.removeAttribute('aria-busy');
            return true;
        }

        const current = { name, controller: new AbortController() };
        pending = current;
        const { signal } = current.controller;
        outlet.setAttribute('aria-busy', 'true');
        const loader = document.createElement('div');
        loader.className = 'route-loader';
        loader.setAttribute('role','status');
        loader.textContent = '正在加载…';
        // Do not leave a stale, interactive page on screen while reading the next one.
        removeActive();
        outlet.replaceChildren(loader);
        const stopLoading = () => loader.remove();
        signal.addEventListener('abort', stopLoading, {once:true});
        try {
            onMount?.();
            const file = prefix + name;
            const html = await cachedResource(routePages, 'pages/' + file + '.html', text => text);
            if (signal.aborted) return false;
            const root = document.createElement('div');
            root.className = prefix ? 'tool-view' : 'page-view';
            root.dataset.route = name;
            if (context?.tool) root.dataset.initialTool = context.tool;
            if (context?.game) root.dataset.initialGame = context.game;
            root.innerHTML = html;
            const [applyStyles] = await Promise.all([prepareRouteStyles(root, signal), loadRouteScript(file)]);
            if (signal.aborted) return false;

            applyStyles();
            outlet.replaceChildren(root);
            current.element = root;
            active = current;
            pending = undefined;
            mountSelects(root, signal);
            const initialized = window[name + 'Init']?.(root, signal);
            if (!signal.aborted) {
                if (name === 'library') fadePageIn(root.querySelector('.library-top'));
                else fadePageIn(root);
            }
            await initialized;
            return !signal.aborted && !pending;
        } catch (error) {
            if (!signal.aborted && (active === current || pending === current) && (!pending || pending === current)) {
                console.error(error);
                clear();
                outlet.textContent = '页面加载失败，请重试。';
            }
            return false;
        } finally {
            stopLoading();
            if (pending === current) pending = undefined;
            if (!pending) outlet.removeAttribute('aria-busy');
        }
    }

    return { open, clear };
}
