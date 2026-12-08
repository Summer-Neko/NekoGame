const routeScripts = new Map();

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

function fadePageIn(element) {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        element.animate([{ opacity: .35, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }],
            { duration: 155, easing: 'ease-out' });
    }
}

function createRouteOutlet(outlet, prefix = '', parentSignal) {
    let active;
    let pending;

    function cancelPending() {
        pending?.controller.abort();
        pending?.exit?.cancel();
        pending = undefined;
    }

    function removeActive() {
        if (!active) return;
        active.controller.abort();
        NekoCharts.disposeWithin(active.element);
        active.element.remove();
        active = undefined;
    }

    function clear() {
        cancelPending();
        removeActive();
        outlet.replaceChildren();
        outlet.removeAttribute('aria-busy');
    }
    parentSignal?.addEventListener('abort', clear, { once: true });

    async function open(name) {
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
        try {
            const file = prefix + name;
            const response = await fetch(`pages/${file}.html`, { signal });
            if (!response.ok) throw new Error(`页面加载失败 (${response.status})`);
            const html = await response.text();
            await loadRouteScript(file);
            if (signal.aborted) return false;

            if (active && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                current.exit = active.element.animate([{ opacity: 1 }, { opacity: .24 }],
                    { duration: 65, fill: 'forwards', easing: 'ease-in' });
                await Promise.race([
                    current.exit.finished.catch(() => {}),
                    new Promise(resolve => setTimeout(resolve, 130))
                ]);
                if (signal.aborted) return false;
            }

            removeActive();
            current.exit?.cancel();
            const root = document.createElement('div');
            root.className = prefix ? 'tool-view' : 'page-view';
            root.dataset.route = name;
            root.innerHTML = html;
            outlet.replaceChildren(root);
            current.element = root;
            active = current;
            pending = undefined;
            mountSelects(root, signal);
            fadePageIn(root);
            await window[`${name}Init`]?.(root, signal);
            return !signal.aborted && !pending;
        } catch (error) {
            if (!signal.aborted && (active === current || pending === current) && (!pending || pending === current)) {
                console.error(error);
                clear();
                outlet.textContent = '页面加载失败，请重试。';
            }
            return false;
        } finally {
            if (pending === current) pending = undefined;
            if (!pending) outlet.removeAttribute('aria-busy');
        }
    }

    return { open, clear };
}
