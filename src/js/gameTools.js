async function prepareCovers(toolList, signal) {
    const covers = {
        gachaGenshin: './assets/tools/genshin-cover.webp',
        gachaZzz: './assets/tools/zzz-cover.webp',
        gachaStarRail: './assets/tools/starrail-cover.webp',
        gachaWuwa: './assets/tools/wuthering-cover.webp',
        gachaMiliastra: './assets/tools/miliastra.webp',
        gachaSilver: './assets/tools/silverpalace-cover.webp'
    };
    const library = window.electronAPI.loadGames().catch(() => []);
    await Promise.all([...toolList.children].map(async card => {
        const tool = card.dataset.tool;
        if (!covers[tool] || signal.aborted) return;
        card.setAttribute('aria-busy','true');
        try {
            const games = await library;
            if (signal.aborted) return;
            const game = games.find(game => game.poster_horizontal && analysisTool(game) === tool);
            const file = game?.poster_horizontal;
            const art = await loadPoster(file && window.electronAPI.filePathToURL(file), covers[tool], signal);
            if (!art || signal.aborted) return;
            const crop = game && art.dataset.fallback !== 'true'
                ? NekoArtworkCrop.get(game.artwork_crops, 'poster_horizontal') : null;
            if (crop) NekoArtworkCrop.applyCrop(art, crop);
            const ratio = (art.naturalWidth || art.width) / (art.naturalHeight || art.height);
            art.classList.toggle('panorama', (crop ? ratio * crop.w / crop.h : ratio) > 2.25);
            card.prepend(art);
        } finally {
            card.removeAttribute('aria-busy');
        }
    }));
}

window.gameToolsInit = function (root, signal) {
    const toolList = root.querySelector('#tool-list');
    const subpage = root.querySelector('#subpage-content');
    const nav = root.querySelector('.tool-nav');
    const back = document.getElementById('tool-back');
    signal.addEventListener('abort', () => { back.hidden = true; back.onclick = null; }, { once: true });
    const picker = nav.querySelector('#tool-switch');
    const menu = nav.querySelector('#tool-menu');
    const dropdown = mountDropdown(picker, menu, signal);
    const tools = createRouteOutlet(subpage, 'gameTools/', signal);
    let navigation = 0;
    let activeCard;
    mountToolOrder(toolList, signal);
    let coversStarted = false;
    function showCovers() {
        if (coversStarted) return;
        coversStarted = true;
        void prepareCovers(toolList, signal).catch(console.error);
    }

    function showCard(card) {
        activeCard = card;
        nav.querySelector('h1').hidden = nav.querySelector('small').hidden = !!card;
        back.hidden = picker.hidden = !card;
        toolList.hidden = !!card;
        subpage.classList.toggle('visible', !!card);
    }

    function goBack() {
        const target = activeCard;
        navigation++;
        tools.clear();
        showCard(null);
        showCovers();
        fadePageIn(toolList);
        target?.focus({ preventScroll: true });
    }

    function label(card) {
        const title = card.querySelector('.tool-title').textContent;
        return title === '抽卡规划' ? title : title + ' · ' + card.querySelector('.tool-description').textContent;
    }

    async function openTool(card) {
        if (card === activeCard) return;
        const request = ++navigation;

        menu.replaceChildren(...[...toolList.children].map(item => {
            const option = document.createElement('button');
            option.className = 'dropdown-choice';
            option.setAttribute('role', 'menuitemradio');
            option.setAttribute('aria-checked', String(card === item));
            option.textContent = label(item);
            option.onclick = () => { dropdown.close(true); openTool(item); };
            return option;
        }));
        if (!await tools.open(card.dataset.tool, () => {
            showCard(card);
            picker.querySelector('span').textContent = label(card);
        }) && request === navigation && !signal.aborted) {
            goBack();
            animationMessage(false, '工具页面加载失败，请重试。');
        }
    }

    toolList.addEventListener('click', event => {
        const card = event.target.closest('[data-tool]');
        if (card) openTool(card);
    });
    if (root.dataset.initialTool) {
        const initial = [...toolList.children].find(card => card.dataset.tool === root.dataset.initialTool);
        if (initial) {
            toolList.hidden = nav.hidden = true;
            openTool(initial).finally(() => { nav.hidden = false; });
        }
    }
    if (!toolList.hidden) showCovers();
    back.onclick = goBack;
    document.addEventListener('keydown', event => {
        if (!activeCard || event.key !== 'Escape' || event.defaultPrevented || event.repeat ||
            event.target.matches?.('input,textarea,select') || document.querySelector(':popover-open,dialog[open]') ||
            [...document.querySelectorAll('.modal,.modal-game')].some(el => el.offsetWidth)) return;
        const expanded = subpage.querySelector('.is-expanded .pool-open');
        if (expanded) expanded.click();
        else goBack();
    }, { signal });

    signal.addEventListener('abort', () => { delete window.handleExport; }, {once:true});
    window.handleExport = async function (gameType, getUidListChannel, exportDataChannel) {
        const modal = root.querySelector('#uidSelectionModal');
        const list = modal.querySelector('#uidListContainer');
        const confirm = modal.querySelector('#confirmUIDSelection');
        const close = modal.querySelector('#closeModal');
        const selectAll = modal.querySelector('#selectAllUIDs');
        const button = root.querySelector('#export' + gameType);
        try {
            const uids = await window.electronAPI.invoke(getUidListChannel);
            if (signal.aborted || !button?.isConnected) return;
            if (!uids.length) {
                animationMessage(false, `没有可导出的 ${gameType} UID`);
                return;
            }

            const currentUid = subpage.querySelector('.selected-display')?.dataset.value;
            const options = uids.map(uid => {
                const option = document.createElement('button');
                option.type = 'button';
                option.className = 'uid-item';
                option.textContent = uid;
                setSelected(option, String(uid) === currentUid || uids.length === 1);
                option.onclick = () => {
                    setSelected(option, !option.classList.contains('selected'));
                    updateSelectAll();
                };
                return option;
            });
            const selected = () => options.filter(option => option.classList.contains('selected'));
            function setSelected(option, value) {
                option.classList.toggle('selected', value);
                option.setAttribute('aria-pressed', String(value));
            }
            function updateSelectAll() {
                const count = selected().length;
                modal.querySelector('#uidCount').textContent = '已选 ' + count + ' / ' + options.length;
                confirm.disabled = !count;
                selectAll.textContent = count === options.length ? '取消全选' : '全选';
            }
            selectAll.onclick = () => {
                const value = selected().length !== options.length;
                options.forEach(option => setSelected(option, value));
                updateSelectAll();
            };
            confirm.onclick = async () => {
                const selectedUids = selected().map(option => option.textContent);
                if (!selectedUids.length) {
                    animationMessage(false, '请至少选择一个 UID。');
                    return;
                }
                closeModal(modal);
                confirm.disabled = true;
                button.disabled = true;
                try {
                    await window.electronAPI.invoke(exportDataChannel, selectedUids);
                } catch (error) {
                    animationMessage(false, `导出失败：${error.message}`);
                } finally {
                    button.disabled = false;
                    confirm.disabled = false;
                }
            };
            close.onclick = () => closeModal(modal);
            list.replaceChildren(...options);
            updateSelectAll();
            openModal(modal);
            (selected()[0] || options[0]).focus({preventScroll:true});
            modal.onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); closeModal(modal); } };
        } catch (error) {
            animationMessage(false, `读取 ${gameType} UID 失败：${error.message}`);
        }
    };
};

function mountToolOrder(list, signal) {
    const key = 'game-tools-order';
    const cards = [...list.querySelectorAll('[data-tool]')];
    const byName = new Map(cards.map(card => [card.dataset.tool, card]));
    const live = document.createElement('span');
    live.className = 'tool-order-status';
    live.setAttribute('role', 'status');
    list.before(live);

    try {
        const saved = JSON.parse(uiPreferences.getItem(key) || '[]');
        if (Array.isArray(saved)) {
            [...new Set([...saved, ...byName.keys()])].forEach(name => {
                const card = byName.get(name);
                if (card) list.append(card);
            });
        }
    } catch (error) {
        console.error('读取工具排序失败:', error);
    }

    function swapCards(card, target) {
        const slot = document.createComment('');
        card.replaceWith(slot);
        target.replaceWith(card);
        slot.replaceWith(target);
        const order = [...list.querySelectorAll('[data-tool]')];
        try {
            uiPreferences.setItem(key, JSON.stringify(order.map(item => item.dataset.tool)));
            live.textContent = card.querySelector('.tool-title').textContent + '已移至第 ' + (order.indexOf(card) + 1) + ' 位';
        } catch (error) {
            animationMessage(false, '保存工具排序失败：' + error.message);
        }
    }

    let gesture;
    let marker;
    let suppressClick = false;
    let floating;

    function mark(target) {
        if (marker === target) return;
        marker?.classList.remove('tool-swap-target');
        marker = target;
        marker?.classList.add('tool-swap-target');
    }

    function dropTarget(x, y) {
        const bounds = list.getBoundingClientRect();
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
        let best = null;
        let nearest = Infinity;
        for (const card of list.children) {
            const rect = card.getBoundingClientRect();
            const dx = Math.max(rect.left - x, x - rect.right, 0);
            const dy = Math.max(rect.top - y, y - rect.bottom, 0);
            const distance = dx ** 2 + dy ** 2;
            if (distance < nearest) {
                best = card;
                nearest = distance;
            }
        }
        return best === gesture.card ? null : best;
    }

    cards.forEach(card => card.setAttribute('aria-description', '可拖动排序，或按 Alt 加方向键调整顺序'));
    list.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        suppressClick = false;
        const card = event.target.closest('[data-tool]');
        if (card) gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, card, sorting: false };
    });
    list.addEventListener('pointermove', event => {
        if (gesture?.id !== event.pointerId) return;
        if (event.buttons === 0) {
            finish(event, false);
            return;
        }
        if (!gesture.sorting) {
            if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 7) return;
            const rect = gesture.card.getBoundingClientRect();
            gesture.sorting = true;
            gesture.grabX = gesture.x - rect.left;
            gesture.grabY = gesture.y - rect.top;
            floating?.remove();
            floating = gesture.card.cloneNode(true);
            floating.querySelector('canvas')?.getContext('2d').drawImage(gesture.card.querySelector('canvas'),0,0);
            floating.classList.add('tool-drag-preview');
            floating.setAttribute('aria-hidden', 'true');
            floating.inert = true;
            floating.style.width = rect.width + 'px';
            floating.style.height = rect.height + 'px';
            document.body.append(floating);
            list.setPointerCapture(event.pointerId);
            list.classList.add('tool-sorting');
            gesture.card.classList.add('tool-dragging');
        }
        floating.style.transform = `translate3d(${event.clientX - gesture.grabX}px,${event.clientY - gesture.grabY}px,0)`;
        const target = dropTarget(event.clientX, event.clientY);
        mark(target);
    });

    function finish(event, commit) {
        if (gesture?.id !== event.pointerId) return;
        if (gesture.sorting) {
            const target = commit && dropTarget(event.clientX, event.clientY);
            if (target) swapCards(gesture.card, target);
            suppressClick = true;
            gesture.card.classList.remove('tool-dragging');
            list.classList.remove('tool-sorting');
            mark(null);
            const preview = floating;
            const rect = gesture.card.getBoundingClientRect();
            if (commit && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                preview.animate([
                    { transform: preview.style.transform, opacity: 1 },
                    { transform: `translate3d(${rect.left}px,${rect.top}px,0)`, opacity: 0 }
                ], { duration: 140, easing: 'ease-out', fill: 'forwards' }).finished
                    .then(() => preview.remove(), () => preview.remove());
            } else {
                preview.remove();
            }
        }
        gesture = null;
    }
    signal.addEventListener('abort', () => floating?.remove(), { once: true });
    list.addEventListener('pointerup', event => finish(event, true));
    list.addEventListener('pointercancel', event => finish(event, false));
    list.addEventListener('lostpointercapture', event => finish(event, false));
    list.addEventListener('pointerleave', () => {
        if (!gesture?.sorting) gesture = null;
    });
    list.addEventListener('click', event => {
        if (suppressClick && event.detail) {
            event.stopImmediatePropagation();
            suppressClick = false;
        }
    }, true);
    list.addEventListener('keydown', event => {
        const card = event.target.closest('[data-tool]');
        if (!card || !event.altKey || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const after = ['ArrowDown', 'ArrowRight'].includes(event.key);
        const target = after ? card.nextElementSibling : card.previousElementSibling;
        if (!target?.matches('[data-tool]')) return;
        swapCards(card, target);
        card.focus();
    });
}
