window.electronAPI.on('gacha-records-status', (_event, status, source) => {
    const tool = document.querySelector('.tool-view');
    if (source && tool?.dataset.route !== source) return;
    const statusElement = tool?.querySelector('#status-display');
    if (statusElement) {
        statusElement.textContent = status;
        statusElement.title = status;
    }
});

function mountGachaRefresh(root, signal, channel, reloadRecords, { beforeRefresh } = {}) {
    const button = root.querySelector('#refresh-data');
    const idleText = button.textContent;

    function reserveButtonSize() {
        if (typeof document === 'undefined' || !button || typeof button.cloneNode !== 'function'
            || typeof button.getBoundingClientRect !== 'function' || !button.parentElement) return;
        const probe = button.cloneNode(false);
        probe.removeAttribute('aria-busy');
        probe.disabled = false;
        probe.style.cssText += ';position:fixed;left:-9999px;top:0;visibility:hidden;pointer-events:none;'
            + 'margin:0;box-sizing:border-box;width:auto;min-width:0;max-width:none;';
        button.parentElement.appendChild(probe);
        let maxWidth = 0;
        let maxHeight = 0;
        try {
            for (const text of [idleText, '正在刷新…', '读取记录中…']) {
                for (const busy of [false, true]) {
                    probe.textContent = text;
                    if (busy) probe.setAttribute('aria-busy', 'true');
                    else probe.removeAttribute('aria-busy');
                    const rect = probe.getBoundingClientRect();
                    maxWidth = Math.max(maxWidth, rect.width);
                    maxHeight = Math.max(maxHeight, rect.height);
                }
            }
        } finally {
            probe.remove();
        }
        if (!button.isConnected || !maxWidth) return;
        button.style.boxSizing = 'border-box';
        button.style.whiteSpace = 'nowrap';
        button.style.minWidth = Math.ceil(maxWidth) + 'px';
        button.style.minHeight = Math.ceil(maxHeight) + 'px';
    }

    reserveButtonSize();
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(reserveButtonSize);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
        document.fonts.ready.then(reserveButtonSize).catch(() => {});
    }

    function setBusy(busy, label) {
        button.disabled = busy;
        const regionButton = root.querySelector('#gacha-region');
        if (regionButton) regionButton.disabled = busy;
        button.textContent = busy ? label : idleText;
        if (busy) button.setAttribute('aria-busy', 'true');
        else button.removeAttribute('aria-busy');
    }

    async function readRecords(result) {
        try {
            await reloadRecords(result);
            return true;
        } catch (error) {
            console.error('读取本地抽卡记录失败:', error);
            if (!signal.aborted) animationMessage(false, '读取本地抽卡记录失败，请稍后刷新重试。');
            return false;
        }
    }

    async function update(startRefresh) {
        let selected = root.dataset?.gachaRegion || 'auto';
        if (startRefresh && beforeRefresh) {
            const wasDisabled = button.disabled;
            button.disabled = true;
            let allowed = false;
            try {
                allowed = await beforeRefresh(selected);
                if (typeof allowed === 'string') selected = allowed;
            } catch (error) {
                console.error('刷新前确认失败:', error);
                if (!signal.aborted) animationMessage(false, '操作失败，请重试。');
            } finally {
                if (!signal.aborted) button.disabled = wasDisabled;
            }
            if (!allowed || signal.aborted) return;
        }
        setBusy(true, startRefresh ? '正在刷新…' : '读取记录中…');
        const loadedRecords = startRefresh ? undefined : readRecords();
        try {
            let result;
            try {
                result = startRefresh
                    ? await window.electronAPI.invoke(channel, selected)
                    : await window.electronAPI.invoke('wait-for-gacha-refresh', channel);
            } catch (error) {
                console.error('获取抽卡记录失败:', error);
                if (!signal.aborted) animationMessage(false, '获取抽卡记录失败，请重试。');
            }
            await loadedRecords;
            if (signal.aborted || (result?.success && !await readRecords(result))) return;
            if (!signal.aborted && result?.message) animationMessage(result.success && !result.partial, result.message);
        } finally {
            if (!signal.aborted) setBusy(false);
        }
    }

    button.addEventListener('click', () => {
        if (!button.disabled) return update(true);
    }, { signal });
    void update(false);
}

// 按卡池分类记录
function categorizeRecords(records) {
    const pools = {};
    records.forEach(record => {
        if (!pools[record.card_pool_type]) {
            pools[record.card_pool_type] = [];
        }
        pools[record.card_pool_type].push(record);
    });
    return pools;
}

function calculateUpAverage(records, commonItems) {
    const upRecords = records.filter(
        r => r.quality_level === 5
        && !isCommonItem(r.name, r.timestamp || r.time, commonItems)
        && (r.card_pool_type === "角色活动跃迁" || r.card_pool_type === "光锥活动跃迁" || r.card_pool_type === "角色活动唤取"
            || r.card_pool_type === "角色联动跃迁" || r.card_pool_type === "光锥联动跃迁"
            || r.card_pool_type === "武器活动祈愿" || r.card_pool_type === "角色活动祈愿" || r.card_pool_type === "武器活动唤取")
    );
    if (upRecords.length === 0) return "还没抽出UP";
    // 遍历UP角色，累加抽数
    let totalDraws = 0;
    upRecords.forEach((record, index) => {
        const nextIndex = index + 1 < upRecords.length
            ? records.indexOf(upRecords[index + 1]) // 下一个UP角色的索引
            : records.length; // 最后一抽的索引
        totalDraws += nextIndex - records.indexOf(record); // 当前UP角色到下一个UP角色的距离
    });
    return totalDraws / upRecords.length; // 平均UP抽数
}

function calculateUpAverageZzz(records, commonItems) {
    const upRecords = records.filter(
        r => r.quality_level === 4
         && !isCommonItem(r.name, r.timestamp || r.time, commonItems)
        && (r.card_pool_type === "独家频段" || r.card_pool_type === "音擎频段")
    );
    if (upRecords.length === 0) return "还没抽出UP";
    // 遍历UP角色，累加抽数
    let totalDraws = 0;
    upRecords.forEach((record, index) => {
        const nextIndex = index + 1 < upRecords.length
            ? records.indexOf(upRecords[index + 1]) // 下一个UP角色的索引
            : records.length; // 最后一抽的索引
        totalDraws += nextIndex - records.indexOf(record); // 当前UP角色到下一个UP角色的距离
    });
    return totalDraws / upRecords.length; // 平均UP抽数
}

function createPoolVisibility(root, modal, key) {
    const options = modal.querySelector('#hidePoolsList');
    const selectAll = modal.querySelector('#hidePoolsSelectAll');
    const submit = modal.querySelector('#hidePoolsConfirm');
    const close = () => closeModal(modal);
    const cards = () => [...root.querySelectorAll('.card-pool')];
    const nameOf = card => card.querySelector('.card-title').textContent.trim();
    let hidden;
    try {
        const saved = JSON.parse(uiPreferences.getItem(key) || '[]');
        hidden = new Set(Array.isArray(saved) ? saved : []);
    } catch {
        hidden = new Set();
    }

    const empty = document.createElement('p');
    empty.className = 'analysis-empty';
    empty.textContent = '当前卡池已全部隐藏，可在设置里重新显示。';
    const container = root.querySelector('#record-display');
    function apply() {
        const rendered = cards();
        rendered.forEach(card => { card.hidden = hidden.has(nameOf(card)); });
        if (rendered.length && rendered.every(card => card.hidden)) container.append(empty);
        else empty.remove();
    }

    function open() {
        const names = [...new Set([...cards().map(nameOf), ...hidden])];
        const choices = names.map(name => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'uid-item';
            button.textContent = name;
            button.classList.toggle('selected', hidden.has(name));
            button.setAttribute('aria-pressed', String(hidden.has(name)));
            button.onclick = () => {
                setChoice(button, !button.classList.contains('selected'));
                updateSelectAll();
            };
            return button;
        });
        function setChoice(button, selected) {
            button.classList.toggle('selected', selected);
            button.setAttribute('aria-pressed', String(selected));
        }
        const allSelected = () => choices.length && choices.every(button => button.classList.contains('selected'));
        function updateSelectAll() {
            selectAll.textContent = allSelected() ? '取消全选' : '全选';
            selectAll.disabled = !choices.length;
        }

        options.replaceChildren(...choices);
        if (!choices.length) options.textContent = '暂无可设置的卡池。';
        updateSelectAll();
        selectAll.onclick = () => {
            const selected = !allSelected();
            choices.forEach(button => setChoice(button, selected));
            updateSelectAll();
        };
        modal.querySelector('#closeHidePoolsModal').onclick = close;
        submit.onclick = () => {
            try {
                const next = choices.filter(button => button.classList.contains('selected')).map(button => button.textContent);
                uiPreferences.setItem(key, JSON.stringify(next));
                hidden = new Set(next);
                apply();
                close();
            } catch (error) {
                animationMessage(false, '无法保存隐藏卡池：' + error.message);
            }
        };
        openModal(modal);
    }

    return { apply, open };
}

function toDatetimeLocalValue(date) {
  // date: Date
  const pad = (n) => String(n).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

function parseRecordTime(record) {

  const t = record.time || record.gacha_time || record.date || record.timestamp;
  if (!t) return null;
  const isoLike = String(t).replace(' ', 'T');
  const d = new Date(isoLike);
  return isNaN(d.getTime()) ? null : d;
}

// 判断一个物品在特定抽卡时间点是否算作常驻
function isCommonItem(name, timestamp, commonItemsList) {
    if (!timestamp) return false;

    // 统一将"YYYY-MM-DD HH:mm:ss"替换为标准 ISO 格式以便正确转换时间戳
    const pullTime = new Date(String(timestamp).replace(' ', 'T')).getTime();

    return commonItemsList.some(item => {
        if (typeof item === 'string') {
            return item === name;
        }
        else if (item?.name === name && typeof item.addedTime === 'string') {
            const addedTime = new Date(item.addedTime.replace(' ', 'T')).getTime();
            // 只有抽卡时间 >= 加入常驻的时间，才算常驻（算歪）
            return pullTime >= addedTime;
        }
        return false;
    });
}
