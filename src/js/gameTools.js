window.gameToolsInit = function (root, signal) {
    const toolList = root.querySelector('#tool-list');
    const subpage = root.querySelector('#subpage-content');
    const back = root.querySelector('#global-back-button');
    const tools = createRouteOutlet(subpage, 'gameTools/', signal);
    let navigation = 0;
    mountToolOrder(toolList, signal);

    function showList(show) {
        toolList.hidden = !show;
        subpage.classList.toggle('visible', !show);
        back.classList.toggle('visible', !show);
        back.hidden = show;
    }

    toolList.addEventListener('click', async event => {
        const card = event.target.closest('[data-tool]');
        if (!card) return;
        const request = ++navigation;
        showList(false);
        if (!await tools.open(card.dataset.tool) && request === navigation && !signal.aborted) {
            showList(true);
            animationMessage(false, '工具页面加载失败，请重试。');
        }
    });

    back.addEventListener('click', () => {
        navigation++;
        tools.clear();
        showList(true);
        fadePageIn(toolList);
    });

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

            const options = uids.map(uid => {
                const option = document.createElement('button');
                option.type = 'button';
                option.className = 'uid-item';
                option.textContent = uid;
                option.setAttribute('aria-pressed', 'false');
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
                selectAll.textContent = selected().length === options.length ? '取消全选' : '全选';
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
        const saved = JSON.parse(localStorage.getItem(key) || '[]');
        if (Array.isArray(saved)) {
            [...new Set([...saved, ...byName.keys()])].forEach(name => {
                const card = byName.get(name);
                if (card) list.append(card);
            });
        }
    } catch (error) {
        console.error('读取工具排序失败:', error);
    }

    function reorder(card, target, after) {
        if (after) target.after(card);
        else target.before(card);
        const order = [...list.querySelectorAll('[data-tool]')];
        try {
            localStorage.setItem(key, JSON.stringify(order.map(item => item.dataset.tool)));
            live.textContent = card.querySelector('.tool-title').textContent + '已移至第 ' + (order.indexOf(card) + 1) + ' 位';
        } catch (error) {
            animationMessage(false, '保存工具排序失败：' + error.message);
        }
    }

    let gesture;
    let marker;
    let suppressClick = false;
    let floating;

    function mark(target, after) {
        marker?.classList.remove('tool-drop-before', 'tool-drop-after');
        marker = target;
        marker?.classList.add(after ? 'tool-drop-after' : 'tool-drop-before');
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
        if (!best || best === gesture.card) return null;
        return { card: best, after: Boolean(gesture.card.compareDocumentPosition(best) & Node.DOCUMENT_POSITION_FOLLOWING) };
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
        mark(target?.card, target?.after);
    });

    function finish(event, commit) {
        if (gesture?.id !== event.pointerId) return;
        if (gesture.sorting) {
            const target = commit && dropTarget(event.clientX, event.clientY);
            if (target) reorder(gesture.card, target.card, target.after);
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
        reorder(card, target, after);
        card.focus();
    });
}
