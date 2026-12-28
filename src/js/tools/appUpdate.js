const AppUpdate = (() => {
    const api = window.electronAPI;
    const subscribers = new Set();
    const byId = id => document.getElementById(id);
    let state;
    let renderedNotes;
    let offeredNotice;
    let installedRelease;
    let installedInitialized = false;
    let installedShown = false;

    function selectReleaseTab(tab) {
        for (const button of byId('installed-release-dialog').querySelectorAll('[role="tab"]')) {
            const selected = button === tab;
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
            byId(button.getAttribute('aria-controls')).hidden = !selected;
        }
        byId('installed-release-scroll').scrollTop = 0;
    }

    function showInstalledRelease() {
        if (!installedRelease) return;
        const dialog = byId('installed-release-dialog');
        if (!dialog.open) {
            selectReleaseTab(byId('installed-release-current-tab'));
            dialog.showModal();
        }
        if (!installedShown) {
            installedShown = true;
            api.invoke('app-installed-release-seen').catch(console.error);
        }
    }

    function presentAutomaticDialogs() {
        if (!installedInitialized || document.hidden) return;
        if (installedRelease?.showOnStartup && !installedShown) {
            showInstalledRelease();
            return;
        }
        if (byId('installed-release-dialog').open || Companion.onboard(presentAutomaticDialogs)) return;
        if (state?.phase === 'available' && state.target !== offeredNotice && !byId('installed-release-dialog').open) {
            offeredNotice = state.target;
            showDialog();
        }
    }

    function openReleaseLink(event) {
        const link = event.target.closest('a[href]');
        if (!link) return;
        event.preventDefault();
        if (/^https?:\/\//i.test(link.href)) api.openExternal(link.href);
    }

    function describe({ phase, target, percent, bytesPerSecond }) {
        return {
            idle: '可以检查应用更新',
            development: '可在开发版模拟更新流程',
            checking: '正在检查更新…',
            retrying: '稍后将自动重试，也可立即检查',
            current: '已是最新版本',
            available: `发现新版本 ${target}`,
            skipped: `已跳过版本 ${target}`,
            downloading: `正在下载 ${percent}%${bytesPerSecond ? ` · ${(bytesPerSecond / 1048576).toFixed(1)} MB/s` : ''}`,
            ready: `版本 ${target} 已下载，可重启安装`,
            installing: '正在启动安装程序…',
            'simulated-installed': '模拟安装完成，应用可以继续使用',
            error: '更新失败，请检查网络后重试'
        }[phase];
    }

    function showDialog() {
        const dialog = byId('app-update-dialog');
        if (!dialog.open) dialog.showModal();
    }

    function setButtons(current, { check, apply, skip }, dialog = false) {
        const { phase, simulated } = current;
        const busy = ['checking', 'downloading', 'installing'].includes(phase);
        if (busy) check.setAttribute('aria-busy', 'true');
        else check.removeAttribute('aria-busy');
        check.disabled = busy || phase === 'ready';
        check.hidden = dialog && ['available', 'downloading', 'ready', 'installing'].includes(phase);
        check.textContent = simulated ? '模拟检查更新' : '检查更新';
        apply.hidden = !['available', 'ready'].includes(phase);
        apply.textContent = phase === 'ready' ? '重启并安装' : '下载更新';
        skip.hidden = phase !== 'available';
    }

    function update(current) {
        state = current;
        const indicator = byId('app-update-indicator');
        indicator.hidden = !['available', 'downloading', 'ready', 'installing', 'error'].includes(current.phase);
        indicator.textContent = describe(current);
        for (const id of ['app-update-progress', 'update-dialog-progress']) {
            const progress = byId(id);
            progress.hidden = current.phase !== 'downloading';
            progress.value = current.percent || 0;
        }

        const channel = current.simulated ? '开发版模拟 · ' : current.previewChannel ? '2.3.20 测试渠道 · ' : '';
        byId('update-dialog-version').textContent = channel + 'v' + current.version;
        byId('app-update-title').textContent = current.target ? '应用更新 ' + current.target : '应用更新';
        byId('update-dialog-status').textContent = describe(current);
        const notes = byId('update-dialog-notes');
        const notesKey = JSON.stringify([current.target, current.notesHtml, current.releaseUrl]);
        if (notesKey !== renderedNotes) {
            renderedNotes = notesKey;
            notes.hidden = !current.target;
            if (current.notesHtml) {
                notes.innerHTML = current.notesHtml;
            } else {
                notes.textContent = '暂无可显示的更新公告。';
                if (current.releaseUrl) {
                    const link = document.createElement('a');
                    link.href = current.releaseUrl;
                    link.textContent = '查看 GitHub 发布说明';
                    notes.append(' ', link);
                }
            }
            notes.closest('.update-dialog-scroll').scrollTop = 0;
        }
        setButtons(current, {
            check: byId('update-dialog-check'), apply: byId('update-dialog-apply'), skip: byId('update-dialog-skip')
        }, true);
        presentAutomaticDialogs();
        subscribers.forEach(listener => listener(current));
    }

    async function request(action, status) {
        try {
            await api.invoke('app-update-action', action);
        } catch (error) {
            console.error(error);
            status.textContent = '无法执行更新操作，请重试。';
        }
    }

    function start() {
        const dialog = byId('app-update-dialog');
        const status = byId('update-dialog-status');
        byId('app-update-indicator').addEventListener('click', showDialog);
        byId('update-dialog-close').addEventListener('click', () => dismissDialog(dialog));
        byId('update-dialog-log').addEventListener('click', showInstalledRelease);
        byId('update-dialog-check').addEventListener('click', () => request('check', status));
        byId('update-dialog-apply').addEventListener('click', () => request(state?.phase === 'ready' ? 'install' : 'download', status));
        byId('update-dialog-skip').addEventListener('click', () => request('skip', status));
        byId('update-dialog-notes').addEventListener('click', openReleaseLink);
        const installedDialog = byId('installed-release-dialog');
        installedDialog.addEventListener('click', openReleaseLink);
        installedDialog.addEventListener('close', presentAutomaticDialogs);
        const releaseTabs = [...installedDialog.querySelectorAll('[role="tab"]')];
        for (const tab of releaseTabs) {
            tab.addEventListener('click', () => selectReleaseTab(tab));
            tab.addEventListener('keydown', event => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
                event.preventDefault();
                const target = event.key === 'Home' ? releaseTabs[0] : event.key === 'End' ? releaseTabs.at(-1)
                    : releaseTabs[(releaseTabs.indexOf(tab) + 1) % releaseTabs.length];
                selectReleaseTab(target);
                target.focus();
            });
        }
        byId('installed-release-close').addEventListener('click', () => dismissDialog(installedDialog));
        document.addEventListener('visibilitychange', presentAutomaticDialogs);
        api.invoke('app-installed-release').then(current => {
            installedRelease = current;
            byId('installed-release-title').textContent = `NekoGame v${current.version} 更新日志`;
            const notes = byId('installed-release-notes');
            if (current.notesHtml) notes.innerHTML = current.notesHtml;
            else notes.textContent = '暂无本版本的离线更新日志。';
            byId('installed-release-history').innerHTML = current.historyHtml;
        }).catch(console.error).finally(() => {
            installedInitialized = true;
            presentAutomaticDialogs();
        });
        api.onAppUpdateState(update);
        api.invoke('app-update-state').then(current => {
            if (!state) update(current);
        }).catch(console.error);
    }

    function mount(root, signal) {
        const status = root.querySelector('#update-status');
        const check = root.querySelector('#checkUpdate');
        const apply = root.querySelector('#apply-update');
        const skip = root.querySelector('#skip-update');
        const log = root.querySelector('#openUpdateLog');
        function display(current) {
            status.textContent = `v${current.version} · ${describe(current)}`;
            setButtons(current, { check, apply, skip });
        }
        subscribers.add(display);
        signal.addEventListener('abort', () => subscribers.delete(display), { once: true });
        if (state) display(state);
        check.addEventListener('click', () => {
            showDialog();
            request('check', byId('update-dialog-status'));
        });
        apply.addEventListener('click', () => {
            showDialog();
            request(state?.phase === 'ready' ? 'install' : 'download', byId('update-dialog-status'));
        });
        skip.addEventListener('click', () => request('skip', status));
        log.addEventListener('click', showInstalledRelease);
    }

    return { start, mount };
})();
