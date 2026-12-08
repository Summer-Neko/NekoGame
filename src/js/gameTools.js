window.gameToolsInit = function (root, signal) {
    const toolList = root.querySelector('#tool-list');
    const subpage = root.querySelector('#subpage-content');
    const back = root.querySelector('#global-back-button');
    const tools = createRouteOutlet(subpage, 'gameTools/', signal);
    let navigation = 0;
    mountToolOrder(toolList);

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

function mountToolOrder(list) {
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

    let dragged;
    let marker;
    let insertAfter = false;
    function clearMarker() {
        marker?.classList.remove('tool-drop-before', 'tool-drop-after');
        marker = null;
    }

    cards.forEach(card => {
        card.draggable = true;
        card.setAttribute('aria-description', '可拖动排序，或按 Alt 加方向键调整顺序');
    });

    list.addEventListener('dragstart', event => {
        dragged = event.target.closest('[data-tool]');
        if (!dragged) return;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', dragged.dataset.tool);
        dragged.classList.add('tool-dragging');
    });
    list.addEventListener('dragover', event => {
        if (!dragged) return;
        const target = event.target.closest('[data-tool]');
        if (!target || target === dragged) {
            clearMarker();
            return;
        }
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        const box = target.getBoundingClientRect();
        const columns = getComputedStyle(list).gridTemplateColumns.split(' ').length;
        const after = columns > 1 ? event.clientX >= box.left + box.width / 2 : event.clientY >= box.top + box.height / 2;
        if (marker === target && insertAfter === after) return;
        clearMarker();
        marker = target;
        insertAfter = after;
        marker.classList.add(after ? 'tool-drop-after' : 'tool-drop-before');
    });
    list.addEventListener('dragleave', event => {
        if (!list.contains(event.relatedTarget)) clearMarker();
    });
    list.addEventListener('drop', event => {
        if (!dragged || !marker) return;
        event.preventDefault();
        reorder(dragged, marker, insertAfter);
        clearMarker();
    });
    list.addEventListener('dragend', () => {
        dragged?.classList.remove('tool-dragging');
        dragged = null;
        clearMarker();
    });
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
