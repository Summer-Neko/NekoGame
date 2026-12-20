// 应用内「自动识别游戏」弹窗，供主界面空状态和游戏库菜单共用。
(function () {
    let modal;
    let ui;
    let options = {};
    let detected = [];
    let scanRequest = 0;
    let isOpen = false;
    let adding = false;
    let previousFocus = null;

    function ensureModal() {
        if (modal) return;
        modal = document.createElement('div');
        modal.id = 'game-detect-modal';
        modal.className = 'modal game-detect-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'game-detect-title');
        modal.innerHTML = `
            <div class="modal-content game-detect-dialog">
                <header class="game-detect-header">
                    <div>
                        <p class="game-detect-eyebrow">游戏库</p>
                        <h2 id="game-detect-title">自动识别游戏</h2>
                    </div>
                    <button type="button" class="game-detect-close" aria-label="关闭">×</button>
                </header>
                <div class="game-detect-body">
                    <p class="game-detect-description">扫描本机的 Steam、Epic、官方启动器与常见安装位置，识别已安装的热门二游、网游和单机游戏。</p>
                    <div class="game-detect-status" role="status" aria-live="polite"></div>
                    <div class="game-detect-results" hidden>
                        <label class="game-detect-all">
                            <input type="checkbox" class="game-detect-select-all">
                            <span>全选新游戏</span>
                            <span class="game-detect-count"></span>
                        </label>
                        <ul class="game-detect-list" aria-label="识别到的游戏"></ul>
                    </div>
                    <div class="game-detect-empty" hidden></div>
                </div>
                <footer class="game-detect-footer">
                    <button type="button" class="game-detect-btn secondary game-detect-rescan">重新扫描</button>
                    <div class="game-detect-actions">
                        <button type="button" class="game-detect-btn secondary game-detect-cancel">取消</button>
                        <button type="button" class="game-detect-btn primary game-detect-add" disabled>添加到游戏库</button>
                    </div>
                </footer>
            </div>
        `;
        document.body.appendChild(modal);
        ui = {
            close: modal.querySelector('.game-detect-close'),
            status: modal.querySelector('.game-detect-status'),
            results: modal.querySelector('.game-detect-results'),
            selectAll: modal.querySelector('.game-detect-select-all'),
            count: modal.querySelector('.game-detect-count'),
            list: modal.querySelector('.game-detect-list'),
            empty: modal.querySelector('.game-detect-empty'),
            rescan: modal.querySelector('.game-detect-rescan'),
            cancel: modal.querySelector('.game-detect-cancel'),
            add: modal.querySelector('.game-detect-add')
        };

        ui.close.addEventListener('click', () => closeDialog());
        ui.cancel.addEventListener('click', () => closeDialog());
        ui.rescan.addEventListener('click', () => { if (!adding) scan(); });
        modal.addEventListener('mousedown', event => {
            if (event.target === modal) closeDialog();
        });
        ui.selectAll.addEventListener('change', () => {
            ui.list.querySelectorAll('input:not([data-update])').forEach(input => { input.checked = ui.selectAll.checked; });
            updateSelection();
        });
        ui.list.addEventListener('change', ({ target }) => {
            // 同一个游戏在多个位置有安装时，一次只能选择一个目标。
            if (target.checked && target.dataset.update) {
                for (const input of ui.list.querySelectorAll('input[data-update]')) {
                    if (input !== target && input.dataset.update === target.dataset.update) input.checked = false;
                }
            }
            updateSelection();
        });
        ui.add.addEventListener('click', addSelected);
        modal.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                closeDialog();
                return;
            }
            if (event.key !== 'Tab') return;
            const items = [...modal.querySelectorAll('button:not(:disabled), input:not(:disabled), [href]')];
            if (!items.length) return;
            const first = items[0];
            const last = items.at(-1);
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
    }

    function setStatus(text, { loading = false, error = false } = {}) {
        ui.status.textContent = '';
        if (loading) {
            const spinner = document.createElement('span');
            spinner.className = 'game-detect-spinner';
            spinner.setAttribute('aria-hidden', 'true');
            ui.status.append(spinner);
        }
        const label = document.createElement('span');
        label.textContent = text;
        ui.status.append(label);
        ui.status.classList.toggle('is-error', error);
    }

    function setControlsLocked(locked) {
        ui.close.disabled = locked;
        ui.cancel.disabled = locked;
        ui.rescan.disabled = locked;
        ui.list.querySelectorAll('input[type="checkbox"]').forEach(input => { input.disabled = locked; });
        updateSelection();
    }

    function updateSelection() {
        if (!ui) return;
        const inputs = [...ui.list.querySelectorAll('input[type="checkbox"]')];
        const fresh = inputs.filter(input => !input.dataset.update);
        const added = fresh.filter(input => input.checked).length;
        const updated = inputs.filter(input => input.checked && input.dataset.update).length;
        const selected = added + updated;
        ui.selectAll.disabled = adding || !fresh.length;
        ui.selectAll.checked = !!fresh.length && added === fresh.length;
        ui.selectAll.indeterminate = added > 0 && added < fresh.length;
        ui.selectAll.hidden = ui.selectAll.nextElementSibling.hidden = !fresh.length;
        ui.count.textContent = '已选择 ' + selected + ' / ' + inputs.length;
        ui.add.disabled = adding || !selected;
        const action = updated && added ? '添加 ' + added + ' 个并更新 ' + updated + ' 个路径'
            : updated || !fresh.length ? '更新路径（' + updated + '）' : '添加所选（' + added + '）';
        ui.add.textContent = adding ? '正在保存…' : action;
    }

    function renderList(games) {
        ui.list.replaceChildren();
        games.forEach((game, index) => {
            const item = document.createElement('li');
            item.className = 'game-detect-item';
            const label = document.createElement('label');
            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = !game.update;
            if (game.update) checkbox.dataset.update = String(game.update.id);
            checkbox.dataset.index = String(index);
            checkbox.setAttribute('aria-label', game.update ? '更新游戏路径 ' + game.update.name : '添加 ' + game.name);
            const main = document.createElement('span');
            main.className = 'game-detect-item-main';
            const head = document.createElement('span');
            head.className = 'game-detect-item-head';
            const name = document.createElement('strong');
            name.textContent = game.update?.name || game.name;
            const category = document.createElement('span');
            category.className = 'game-detect-badge game-detect-badge--category';
            category.textContent = game.update ? '可更新路径' : game.category || '其他';
            const source = document.createElement('span');
            source.className = 'game-detect-badge game-detect-badge--source';
            source.textContent = game.source || '';
            head.append(name, category);
            if (game.source) head.append(source);
            main.append(head);
            function appendPath(prefix, path) {
                const file = document.createElement('span');
                file.className = 'game-detect-path';
                file.textContent = prefix + path;
                file.title = path;
                main.append(file);
            }
            if (game.update) {
                item.classList.add('is-path-update');
                appendPath('原路径　', game.update.path);
                appendPath('新路径　', game.path);
            } else appendPath('', game.path);
            label.append(checkbox, main);
            item.append(label);
            ui.list.append(item);
        });
        updateSelection();
    }

    async function scan() {
        const request = ++scanRequest;
        detected = [];
        ui.results.hidden = true;
        ui.empty.hidden = true;
        ui.status.classList.remove('is-error');
        ui.rescan.disabled = true;
        ui.status.hidden = false;
        ui.list.replaceChildren();
        updateSelection();
        setStatus('正在扫描本机已安装的游戏…', { loading: true });
        let result;
        try {
            result = await window.electronAPI.invoke('detect-installed-games');
        } catch (error) {
            console.error('自动识别游戏失败:', error);
            result = { success: false, message: '自动识别失败，请重试。' };
        }
        if (request !== scanRequest || !isOpen) return;
        ui.rescan.disabled = false;
        ui.status.hidden = true;
        if (!result?.success) {
            ui.status.hidden = false;
            setStatus(result?.message || '自动识别失败，请重试。', { error: true });
            return;
        }
        detected = Array.isArray(result.games) ? result.games : [];
        if (!detected.length) {
            ui.empty.hidden = false;
            if (result.existingCount > 0) {
                ui.empty.textContent = '已识别到 ' + result.existingCount + ' 个游戏，但它们都已在游戏库中。可以继续手动录入其它游戏。';
            } else {
                ui.empty.textContent = '没有识别到新的已安装游戏。请确认游戏已安装，或在游戏库中手动录入。';
            }
            return;
        }
        ui.status.hidden = false;
        const updates = detected.filter(game => game.update).length;
        const fresh = detected.length - updates;
        setStatus(updates ? (fresh ? '发现 ' + fresh + ' 个新游戏，另有 ' : '发现 ')
            + updates + ' 处路径变化。勾选后仅更新启动路径，保留游戏名称、图片和游玩记录。'
            : '发现 ' + fresh + ' 个新游戏，请选择要添加的游戏。');
        detected.sort((a, b) => Number(!!b.update) - Number(!!a.update));
        renderList(detected);
        ui.results.hidden = false;
        (ui.add.disabled ? ui.list.querySelector('input') : ui.add).focus({ preventScroll: true });
    }

    async function addSelected() {
        if (adding) return;
        const inputs = [...ui.list.querySelectorAll('input[type="checkbox"]')];
        const selected = inputs.filter(input => input.checked)
            .map(input => detected[Number(input.dataset.index)]).filter(Boolean);
        if (!selected.length) return;
        adding = true;
        setControlsLocked(true);
        let added = 0;
        let updated = 0;
        let failed = 0;
        for (const game of selected) {
            try {
                if (game.update) {
                    await window.electronAPI.invoke('update-detected-game-path', { id: game.update.id, path: game.path });
                    updated++;
                    continue;
                }
                await window.electronAPI.addGame({
                    name: game.name,
                    icon: game.icon || './assets/icon.png',
                    poster_vertical: game.poster_vertical || './assets/poster_vertical.webp',
                    poster_horizontal: game.poster_horizontal || './assets/poster_horizontal.webp',
                    path: game.path
                });
                added++;
            } catch (error) {
                console.error('保存识别到的游戏失败:', game.name, error);
                failed++;
            }
        }
        adding = false;
        const callback = options.onAdded;
        closeDialog();
        if (typeof animationMessage === 'function') {
            const summary = [];
            if (added) summary.push('已添加 ' + added + ' 个游戏');
            if (updated) summary.push('已更新 ' + updated + ' 个游戏的路径');
            if (failed) summary.push(failed + ' 项保存失败，请重新扫描');
            animationMessage(!failed, summary.join('，') + '。');
        }
        if (typeof callback === 'function') {
            try { callback(added, failed, updated); } catch (error) { console.error('刷新游戏列表失败:', error); }
        }
    }

    function closeDialog() {
        if (!modal || adding) return;
        isOpen = false;
        options.onClose?.();
        scanRequest++;
        if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected) {
            previousFocus.focus({ preventScroll: true });
        }
        if (typeof closeModal === 'function') closeModal(modal);
        else modal.style.display = 'none';
    }

    function open(nextOptions = {}) {
        ensureModal();
        options = nextOptions || {};
        isOpen = true;
        adding = false;
        previousFocus = document.activeElement;
        ui.selectAll.disabled = false;
        ui.rescan.disabled = false;
        ui.cancel.disabled = false;
        ui.close.disabled = false;
        if (typeof openModal === 'function') openModal(modal);
        else modal.style.display = 'flex';
        ui.close.focus({ preventScroll: true });
        void scan();
    }

    window.GameDetect = { open };
})();
