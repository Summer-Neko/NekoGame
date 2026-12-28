// 抽卡页面共用菜单。切换区服只影响下次联网刷新，保留本地所有 UID。
function mountGachaSettings(root, signal, game, { poolVisibility, loadGachaRecords, openDeleteByTimeModal, transfer }) {
    const trigger = root.querySelector('#settings-btn');
    const menu = root.querySelector('#settings-menu');
    const dropdown = mountDropdown(trigger, menu, signal);
    const close = () => dropdown.close(true);
    const main = document.createElement('div');
    const picker = document.createElement('div');
    picker.hidden = true;
    menu.replaceChildren(main, picker);

    function section(title) {
        const group = document.createElement('div');
        group.className = 'settings-section';
        const heading = document.createElement('div');
        heading.className = 'settings-section-title';
        heading.textContent = title;
        group.append(heading);
        main.append(group);
        return group;
    }

    function item(group, id, text, action) {
        const button = document.createElement('button');
        button.id = id;
        button.type = 'button';
        button.className = 'settings-item dropdown-choice';
        button.setAttribute('role', 'menuitem');
        button.textContent = text;
        if (action) button.addEventListener('click', async () => {
            close();
            button.disabled = true;
            try {
                const result = await action();
                if (!signal.aborted && result?.message) animationMessage(result.success, result.message);
            } catch {
                if (!signal.aborted) animationMessage(false, text + '失败，请重试。');
            } finally {
                button.disabled = false;
            }
        }, { signal });
        group.append(button);
        return button;
    }

    const sync = section('同步');
    const region = item(sync, 'gacha-region', '同步区服');
    const value = document.createElement('span');
    region.append(value);
    const choices = { auto: '自动', cn: '国服' };
    if (game === 'silver') Object.assign(choices, { cn: '国服（官服）', bili: '国服（B 服）' });
    choices.global = game === 'wuWa' ? '国际服' : '国际服（自动分区）';
    if (game !== 'wuWa') Object.assign(choices, { asia: '亚洲服', hmt: '港澳台服', eu: '欧洲服', na: '美洲服' });
    const key = 'gacha-region-' + game;
    const saved = uiPreferences.getItem(key);
    const back = item(picker, 'region-back', '‹  同步区服');
    const hint = document.createElement('p');
    hint.className = 'settings-hint';
        hint.textContent = game === 'silver' ? '自动模式下检测到多个客户端时，可在刷新时选择。B 服会在游戏内打开记录页时通过临时本地代理获取。'
        : '自动使用最近的记录链接。指定区服后，请先在游戏中打开该区的记录页。';
    picker.append(hint);
    for (const [id, label] of Object.entries(choices)) {
        const option = item(picker, 'region-' + id, label);
        option.setAttribute('role', 'menuitemradio');
        option.dataset.region = id;
        option.onclick = () => {
            try {
                rememberRegion(id);
                showMain();
                region.focus();
            } catch {
                animationMessage(false, '无法保存同步区服。');
            }
        };
    }
    function rememberRegion(id) {
        uiPreferences.setItem(key, id);
        select(id);
    }
    function select(id) {
        root.dataset.gachaRegion = id;
        value.textContent = choices[id] + '  ›';
        root.querySelector('#refresh-data').title = '同步区服 · ' + choices[id];
        for (const option of picker.querySelectorAll('[data-region]')) {
            option.setAttribute('aria-checked', String(option.dataset.region === id));
        }
    }
    select(Object.hasOwn(choices, saved) ? saved : 'auto');
    function showMain() {
        picker.hidden = true;
        main.hidden = false;
        menu.scrollTop = 0;
    }
    region.onclick = () => {
        main.hidden = true;
        picker.hidden = false;
        picker.querySelector('[aria-checked="true"]').focus();
    };
    back.onclick = () => { showMain(); region.focus(); };
    menu.addEventListener('beforetoggle', showMain, { signal });

    const silver = game === 'silver';
    const wuwa = game === 'wuWa';
    if (!silver) {
        const cache = wuwa ? 'wuwa' : game === 'miliastra' ? 'genshin' : game;
        item(sync, 'menu-clear-url-cache', wuwa ? '打开日志位置' : '打开缓存位置',
            () => window.electronAPI.invoke('clear-' + cache + '-url-cache', root.dataset.gachaRegion));
    }
    const display = section('分析与显示');
    item(display, 'menu-hide-pools', '隐藏卡池', poolVisibility.open);
    if (!silver && game !== 'miliastra') {
        item(display, 'menu-common-items', '打开常驻名单');
        mountGachaCommonItems(root, signal, close, loadGachaRecords);
    }

    const data = section('记录管理');
    if (silver) {
        item(data, 'silver-export', '导出当前账号 JSON', () => transfer(false));
        item(data, 'silver-import', '导入 JSON', () => transfer(true));
    } else if (wuwa) {
        item(data, 'exportWuWa', '导出 Excel', () => window.electronAPI.invoke('exportGachaData'));
    } else {
        const type = game[0].toUpperCase() + game.slice(1);
        item(data, 'export' + type, '导出数据',
            () => handleExport(type, 'get-' + game + '-player-uids', 'export-' + game + '-data'));
        if (game !== 'miliastra') {
            item(data, 'import' + type, '导入数据', () => window.electronAPI.invoke('import-' + game + '-data'));
        }
    }
    if (openDeleteByTimeModal) item(data, 'menu-delete-by-time', '按时间删除抽卡记录', openDeleteByTimeModal);
    if (game !== 'miliastra') {
        section('美术资源').dataset.artSettings = '';
        Companion.attach(root, game);
    }
    return { rememberRegion };
}
