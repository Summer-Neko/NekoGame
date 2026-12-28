function createSilverGuide(root, signal, transfer) {
    const dialog = root.querySelector('.silver-guide');
    const find = selector => dialog.querySelector(selector);
    const feedback = find('.silver-feedback');
    const uid = find('[name=uid]');
    const closeButton = find('.silver-consent-close');
    const invoke = (...args) => window.electronAPI.invoke(...args);
    const labels = { cn: '官服', bili: 'B 服', global: '国际服' };
    const descriptions = {
        cn: '自动获取全部卡池的破幕记录',
        bili: '在游戏内打开破幕记录，通过临时代理自动获取',
        global: '按当前登录角色自动分区，获取全部卡池'
    };
    const poolMarks = { waiting: '○', waiting_page: '⏳', capturing: '⏳', done: '✅', error: '⚠️' };
    let resolveDialog;
    let capturing = false;
    let lastProgress = null;
    let captureResult = null;
    let removeProgressListener = null;

    function button(text, action, primary = false) {
        const node = document.createElement('button');
        node.type = 'button';
        node.textContent = text;
        if (primary) node.className = 'primary';
        node.onclick = action;
        return node;
    }

    function show(name, title, ...buttons) {
        for (const part of dialog.querySelectorAll('[data-stage]')) part.hidden = part.dataset.stage !== name;
        find('h2').textContent = title;
        find('footer').replaceChildren(...buttons);
        feedback.textContent = '';
        find('.silver-consent-body').scrollTop = 0;
        closeButton.disabled = capturing;
        dialog.classList.toggle('is-capturing', capturing);
        if (!dialog.open) dialog.showModal();
        (find('[data-stage="' + name + '"] button') || find('footer button.primary') || find('footer button'))?.focus();
    }

    function finish(value) {
        if (dialog.open) dialog.close();
        const resolve = resolveDialog;
        resolveDialog = null;
        capturing = false;
        captureResult = null;
        lastProgress = null;
        resolve?.(value);
    }

    const cancel = () => {
        if (capturing) return;
        finish(captureResult || undefined);
    };

    function onAbort() {
        if (capturing) {
            capturing = false;
            void invoke('stop-silver-bili-capture').catch(() => {});
        }
        if (dialog.open) dialog.close();
        const resolve = resolveDialog;
        resolveDialog = null;
        captureResult = null;
        lastProgress = null;
        resolve?.(null);
    }
    signal.addEventListener('abort', onAbort, { once: true });
    removeProgressListener = window.electronAPI.on('silver-bili-progress', (_event, state) => {
        if (!dialog.open || !state) return;
        lastProgress = state;
        renderProgress(state);
    });
    if (typeof removeProgressListener === 'function') {
        signal.addEventListener('abort', removeProgressListener, { once: true });
    }
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        if (!capturing) cancel();
    }, { signal });
    closeButton.onclick = cancel;

    async function choose(selected) {
        const channels = await invoke('silver-channels');
        if (signal.aborted) return undefined;
        const target = ['asia', 'eu', 'na', 'hmt'].includes(selected) ? 'global' : selected;
        if (selected === 'bili' || (selected !== 'auto' && channels.includes(target))) return selected;
        if (selected === 'auto' && channels.length === 1) return channels[0];
        return await new Promise(resolve => {
            resolveDialog = resolve;
            if (selected !== 'auto' || !channels.length) {
                find('[data-stage=missing] p').textContent = '未检测到' + (labels[target] || '白银之城') +
                    '客户端。请检查启动器安装路径或在设置中切换同步区服，也可以导入 JSON 备份。';
                show('missing', '未找到客户端', button('取消', cancel));
                return;
            }
            find('.silver-channels').replaceChildren(...channels.map(id => {
                const option = button(labels[id], () => {
                    finish(id);
                });
                const hint = document.createElement('small');
                hint.textContent = descriptions[id];
                option.append(hint);
                return option;
            }));
            show('choose', '选择同步渠道', button('取消', cancel));
        });
    }

    function initialProgress() {
        return {
            message: '正在启动临时代理，请稍候…',
            pools: ['2001', '1001', '3001', '1002', '4001'].map((id, index) => ({
                id, name: ['限时剧目', '固定剧目', '限时独白', '固定独白', '首演剧目'][index],
                status: 'waiting', count: 0, message: ''
            }))
        };
    }

    function renderProgress(state) {
        const message = find('[data-role=bili-message]');
        if (message) message.textContent = state.message || '';
        const list = find('.silver-guide-pools');
        if (!list || !Array.isArray(state.pools)) return;
        list.replaceChildren(...state.pools.map(pool => {
            const item = document.createElement('li');
            item.className = 'silver-guide-pool is-' + pool.status;
            const main = document.createElement('span');
            main.className = 'silver-guide-pool-main';
            const mark = document.createElement('span');
            mark.className = 'silver-guide-pool-mark';
            mark.setAttribute('aria-hidden', 'true');
            mark.textContent = poolMarks[pool.status] || '○';
            const name = document.createElement('span');
            name.className = 'silver-guide-pool-name';
            name.textContent = pool.name;
            const detail = document.createElement('span');
            detail.className = 'silver-guide-pool-detail';
            if (pool.status === 'done') detail.textContent = pool.count ? '已获取 ' + pool.count + ' 条' : '暂无记录';
            else if (pool.status === 'capturing') detail.textContent = '正在获取…';
            else if (pool.status === 'waiting_page') detail.textContent = '等待记录页面';
            else if (pool.status === 'error') detail.textContent = pool.message || '获取失败';
            else detail.textContent = '';
            main.append(mark, name, detail);
            item.append(main);
            if (pool.status === 'error' && pool.message) {
                const note = document.createElement('small');
                note.textContent = pool.message + ' 重新打开该卡池的记录页即可重试。';
                item.append(note);
            }
            return item;
        }));
    }

    async function stopCapture() {
        const stopButton = find('footer button.primary');
        if (stopButton) {
            stopButton.disabled = true;
            stopButton.textContent = '正在结束…';
        }
        try {
            const stopped = await invoke('stop-silver-bili-capture');
            if (!stopped?.success && !capturing) feedback.textContent = stopped?.message || '';
        } catch {
            feedback.textContent = '结束同步失败，请稍后重试。';
        }
    }

    async function startCapture() {
        if (capturing) return;
        capturing = true;
        captureResult = null;
        lastProgress = initialProgress();
        renderProgress(lastProgress);
        show('progress', '正在获取破幕记录', button('结束同步', stopCapture, true));
        let result;
        try {
            result = await invoke('start-silver-bili-capture');
        } catch {
            result = { success: false, message: '无法启动 B 服同步，请稍后重试。' };
        }
        capturing = false;
        closeButton.disabled = false;
        dialog.classList.remove('is-capturing');
        if (signal.aborted) return;
        captureResult = result || { success: false, message: '同步已结束。' };
        if (captureResult.success) {
            if (lastProgress && captureResult.uid) lastProgress.uid = captureResult.uid;
            if (lastProgress && captureResult.message) lastProgress.message = captureResult.message;
            if (lastProgress) renderProgress(lastProgress);
            show('progress', captureResult.partial ? '同步已结束（部分卡池未完成）' : '同步完成',
                button('重新获取', startCapture), button('完成', () => finish(captureResult), true));
        } else {
            show('bili', '获取 B 服破幕记录', button('取消', cancel), button('开始获取', startCapture, true));
            feedback.textContent = captureResult.message || '同步失败，请重试。';
        }
    }

    async function capture() {
        if (dialog.open) return null;
        return await new Promise(resolve => {
            resolveDialog = resolve;
            show('bili', '获取 B 服破幕记录',
                button('取消', cancel), button('开始获取', startCapture, true));
        });
    }

    async function importJson() {
        uid.value = '';
        const result = await new Promise(resolve => {
            resolveDialog = resolve;
            show('bili-import', '导入 B 服破幕记录 JSON', button('取消', cancel), button('选择 JSON', () => {
                const value = uid.value.trim();
                if (value && !/^\d{1,24}$/.test(value)) {
                    feedback.textContent = '请填写数字 UID。';
                    uid.focus();
                    return;
                }
                finish(value);
            }, true));
        });
        if (result !== undefined && !signal.aborted) await transfer(true, result);
    }

    return { choose, capture, importJson };
}
