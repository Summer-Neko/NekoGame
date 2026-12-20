const Companion = (() => {
    const api = window.electronAPI;
    const games = { genshin: '原神', zzz: '绝区零', starRail: '崩坏：星穹铁道', wuWa: '鸣潮', silver: '白银之城' };
    const active = new Map();
    const welcomeKey = 'nekogame.welcome.art.v1';
    let guideActive = false;

    function label(game, text) {
        active.set(game, text);
        document.querySelectorAll('[data-art-update="' + game + '"]').forEach(button => {
            button.disabled = Boolean(text);
            button.textContent = text || '下载 / 更新美术资源';
        });
    }
    api.on('art-progress', (_, state) => {
        const {game, completed, total} = state;
        if (Object.hasOwn(games, game)) ArtProgress.update(state);
        if (Object.hasOwn(games, game)) label(game, '美术资源 ' + completed + ' / ' + total);
    });

    async function update(game, silent = false) {
        if (active.get(game)) return true;
        label(game, '正在核对本地资源…');
        ArtProgress.start(game);
        try {
            const result = await api.invoke('art-update', game);
            ArtProgress.update({ ...result, done: true });
            const { failed, offline, total } = result;
            drawArt.invalidate();
            if (!silent) animationMessage(!failed && !offline, games[game] + ' · ' +
                (offline ? '使用本地索引，' : '') + (total - failed) + ' 项已就绪' +
                (failed ? '，' + failed + ' 项待重试' : ''));
            return !failed && !offline;
        } catch {
            ArtProgress.update({ game, phase: '更新失败', failed: 1, completed: 1, done: true });
            if (!silent) animationMessage(false, '暂时无法更新美术资源，请稍后再试');
            return false;
        } finally {
            label(game, '');
        }
    }

    async function downloadAll(background = false) {
        if (!background) animationMessage(true, '正在下载角色和武器图片，点击顶部进度可查看详情');
        const incomplete = [];
        for (const game of Object.keys(games)) {
            if (!await update(game, true)) incomplete.push(games[game]);
        }
        uiPreferences.setItem('art.lastComplete', String(Date.now()));
        if (!background) animationMessage(!incomplete.length, incomplete.length
            ? incomplete.join('、') + ' 的部分素材未更新，可从抽卡设置重试' : '角色和武器图片已保存到本地');
    }

    function attach(root, game) {
        const menu = root.querySelector('#settings-menu');
        if (!menu) return;
        if (!Object.hasOwn(games, game)) {
            const note = document.createElement('div');
            note.className = 'settings-hint';
            note.textContent = '该玩法暂无可下载的角色美术';
            menu.append(note);
            return;
        }
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'settings-item dropdown-choice';
        button.setAttribute('role', 'menuitem');
        button.dataset.artUpdate = game;
        button.title = '已下载的图片会保留，只补齐新增或缺失的资源';
        button.onclick = () => { void update(game); };
        const firstDivider = menu.querySelector('.settings-divider');
        if (firstDivider) firstDivider.before(button);
        else menu.append(button);
        label(game, active.get(game));
        menu.addEventListener('beforetoggle', async e => {
            if (e.newState !== 'open' || active.get(game)) return;
            const info = await api.invoke('art-estimate', game).catch(() => null);
            if (!active.get(game) && info) button.textContent = '更新美术资源 · ' + ArtProgress.estimate(info);
        });
    }

    function onboard(done) {
        if (guideActive) return true;
        if (uiPreferences.getItem(welcomeKey)) return false;
        guideActive = true;
        const dialog = document.createElement('dialog');
        dialog.className = 'neko-dialog welcome';
        dialog.setAttribute('aria-labelledby', 'welcome-title');
        dialog.innerHTML = `<form method="dialog">
            <small>NEKO GAME　 /　 快速设置</small>
            <h2 id="welcome-title">准备好您的游戏空间</h2>
            <p>选择想启用的功能，之后也能在游戏库和抽卡设置里单独使用。</p>
            <label><input type="checkbox" name="scan" checked><span><b>查找电脑上的游戏</b>
                <small>扫描结束后，由你确认哪些游戏加入游戏库。</small></span></label>
            <label><input type="checkbox" name="art"><span><b>提前下载抽卡美术资源</b>
                <small>包含角色、武器等，按游戏保存在数据目录。跳过后仍可按需加载。<em>正在计算下载量…</em></small></span></label>
            <footer><button value="skip">跳过</button><button class="primary" value="apply">完成设置</button></footer>
        </form>`;
        document.body.append(dialog);
        Promise.all(Object.keys(games).map(game => api.invoke('art-estimate', game))).then(plans => {
            const summary = { totalBytes: 0, count: 0, unknown: 0 };
            for (const info of plans) for (const key of Object.keys(summary)) summary[key] += info[key];
            dialog.querySelector('em').textContent = '预计下载 ' + ArtProgress.estimate(summary);
        }).catch(() => { dialog.querySelector('em').textContent = '开始下载前将核对本地文件'; });
        dialog.onclose = () => {
            const apply = dialog.returnValue === 'apply';
            const scan = apply && dialog.querySelector('[name=scan]').checked;
            const art = apply && dialog.querySelector('[name=art]').checked;
            uiPreferences.setItem(welcomeKey, '1');
            dialog.remove();
            if (art) {
                uiPreferences.setItem('art.keepUpdated', '1');
                void downloadAll();
            }
            const finish = () => { guideActive = false; done(); };
            if (scan) window.GameDetect.open({
                onAdded: () => window.dispatchEvent(new Event('library-detected')),
                onClose: () => setTimeout(finish, 200)
            });
            else finish();
        };
        dialog.showModal();
        return true;
    }

    document.addEventListener('DOMContentLoaded', async () => {
        await uiPreferences.ready;
        if (uiPreferences.getItem('art.keepUpdated') && Date.now() - Number(uiPreferences.getItem('art.lastComplete')) > 86400000) {
            setTimeout(() => downloadAll(true), 8000);
        }
        const tip = document.createElement('div');
        tip.className = 'neko-tip';
        tip.setAttribute('popover', 'manual');
        tip.setAttribute('role', 'tooltip');
        document.body.append(tip);
        let target, nativeTitle, timer;
        function dismiss() {
            clearTimeout(timer);
            if (tip.matches(':popover-open')) tip.hidePopover();
            if (target && !target.hasAttribute('title')) target.title = nativeTitle;
            target = null;
        }
        function reveal(event) {
            if (target?.contains(event.target)) return;
            dismiss();
            const el = event.target.closest?.('[title]');
            if (!el?.title || typeof el.title !== 'string') return;
            target = el;
            nativeTitle = el.title;
            el.removeAttribute('title');
            timer = setTimeout(() => {
                if (!el.isConnected || el.hasAttribute('title')) return dismiss();
                tip.textContent = nativeTitle;
                tip.showPopover();
                const rect = el.getBoundingClientRect();
                const x = event.clientX || rect.left + rect.width / 2;
                const y = event.clientY || rect.bottom;
                tip.style.left = Math.max(8, Math.min(x + 10, innerWidth - tip.offsetWidth - 8)) + 'px';
                tip.style.top = Math.max(6, y + 22 + tip.offsetHeight > innerHeight ?
                    y - tip.offsetHeight - 10 : y + 17) + 'px';
            }, 340);
        }
        document.addEventListener('pointerover', reveal, true);
        document.addEventListener('pointerout', event => {
            if (!target?.contains(event.relatedTarget)) dismiss();
        }, true);
        document.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) reveal(e); });
        for (const type of ['scroll', 'pointerdown', 'focusout', 'keydown', 'blur']) window.addEventListener(type, dismiss, true);
    });
    return { onboard, attach, games, busy: () => [...active.values()].some(Boolean) };
})();
