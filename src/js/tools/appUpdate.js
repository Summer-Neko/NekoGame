const AppUpdate = (() => {
    const api = window.electronAPI;
    let state;
    const subscribers = new Set();

    function describe(current) {
        const { phase, target, percent, bytesPerSecond } = current;
        return {
            idle: '可以检查应用更新',
            development: '开发模式 · 应用更新已停用',
            checking: '正在检查更新…',
            current: '已是最新版本',
            available: `发现新版本 ${target}`,
            skipped: `已跳过版本 ${target}`,
            downloading: `正在下载 ${percent}%${bytesPerSecond ? ` · ${(bytesPerSecond / 1048576).toFixed(1)} MB/s` : ''}`,
            ready: `版本 ${target} 已下载，可重启安装`,
            installing: '正在启动安装程序…',
            error: '更新失败，请检查网络后重试'
        }[phase];
    }

    function render(current) {
        const indicator = document.getElementById('app-update-indicator');
        indicator.hidden = !['available', 'downloading', 'ready', 'installing', 'error'].includes(current.phase);
        indicator.textContent = describe(current);
        const progress = document.getElementById('app-update-progress');
        progress.hidden = current.phase !== 'downloading';
        progress.value = current.percent || 0;
    }

    function update(current) {
        state = current;
        render(current);
        subscribers.forEach(listener => listener(current));
    }

    function start() {
        api.onAppUpdateState(update);
        api.invoke('app-update-state').then(current => {
            if (!state) update(current);
        }).catch(console.error);
    }

    function mount(root, signal) {
        const status = root.querySelector('#update-status');
        const check = root.querySelector('#checkUpdate');
        const action = root.querySelector('#apply-update');
        const skip = root.querySelector('#skip-update');
        const log = root.querySelector('#openUpdateLog');
        function display(current) {
            const { phase, version } = current;
            status.textContent = `v${version} · ${describe(current)}`;
            if (['checking', 'downloading', 'installing'].includes(phase)) check.setAttribute('aria-busy', 'true');
            else check.removeAttribute('aria-busy');
            check.disabled = ['development', 'checking', 'downloading', 'ready', 'installing'].includes(phase);
            action.hidden = !['available', 'ready'].includes(phase);
            action.textContent = phase === 'ready' ? '重启并安装' : '下载更新';
            skip.hidden = phase !== 'available';
        }
        async function request(actionName) {
            try {
                await api.invoke('app-update-action', actionName);
            } catch (error) {
                console.error(error);
                if (!signal.aborted) status.textContent = '无法执行更新操作，请重试。';
            }
        }
        subscribers.add(display);
        signal.addEventListener('abort', () => subscribers.delete(display), { once: true });
        if (state) display(state);
        check.addEventListener('click', () => request('check'));
        action.addEventListener('click', () => request(state?.phase === 'ready' ? 'install' : 'download'));
        skip.addEventListener('click', () => request('skip'));
        log.addEventListener('click', () => api.send('open-update-log'));
    }

    return { start, mount };
})();
