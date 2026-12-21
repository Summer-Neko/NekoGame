const Companion = (() => {
    const api = window.electronAPI;
    const games = { genshin: '原神', zzz: '绝区零', starRail: '崩坏：星穹铁道', wuWa: '鸣潮', silver: '白银之城' };
    const active = new Map();
    const queued = new Set();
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

    function selectedGames() {
        const saved = uiPreferences.getItem('art.games');
        if (saved) {
            try {
                const parsed = JSON.parse(saved);
                if (Array.isArray(parsed)) return [...new Set(parsed.filter(game => Object.hasOwn(games, game)))];
            } catch { /* 使用旧版默认 */ }
        }
        // 旧版只有 keepUpdated 开关，没有按游戏记录时保持更新全部游戏的旧行为。
        return uiPreferences.getItem('art.keepUpdated') ? Object.keys(games) : [];
    }

    async function downloadSelected(selected, background = false) {
        const list = [...new Set((selected || []).filter(game => Object.hasOwn(games, game)))];
        if (!list.length) return;
        if (!background) animationMessage(true, '正在下载角色和武器图片，点击顶部进度可查看详情');
        const incomplete = [];
        for (const game of list) queued.add(game);
        try {
            for (const game of list) {
                if (!await update(game, true)) incomplete.push(games[game]);
            }
        } finally {
            for (const game of list) queued.delete(game);
        }
        uiPreferences.setItem('art.lastComplete', String(Date.now()));
        if (!background) animationMessage(!incomplete.length, incomplete.length
            ? incomplete.join('、') + ' 的部分素材未更新，可从抽卡设置重试' : '角色和武器图片已保存到本地');
    }

    async function promptDownload(game, signal) {
        if (!Object.hasOwn(games, game)) return;
        const promptedKey = 'art.prompt.' + game;
        if (uiPreferences.getItem(promptedKey) || queued.has(game) || active.get(game)) return;
        await new Promise(resolve => setTimeout(resolve, 350));
        if (signal?.aborted) return;
        let info;
        try {
            info = await api.invoke('art-estimate', game);
        } catch {
            return;
        }
        if (signal?.aborted || queued.has(game) || active.get(game)) return;
        if (!info?.count) {
            uiPreferences.setItem(promptedKey, '1');
            return;
        }
        const dialog = document.createElement('dialog');
        dialog.className = 'neko-dialog art-prompt';
        dialog.setAttribute('aria-labelledby', 'art-prompt-title');
        dialog.innerHTML = `<form method="dialog">
            <small>NEKO GAME　 /　 美术资源</small>
            <h2 id="art-prompt-title">下载${games[game]}的美术资源？</h2>
            <p>当前游戏的抽卡图片还没有保存到本地。取消将会逐张按需加载，可能较慢，并且依然会保存在本地。</p>
            <p>现在下载当前游戏的美术资源，预计 <b>${ArtProgress.estimate(info)}</b>，之后可以离线使用。</p>
            <footer><button value="skip">暂不下载，按需加载</button><button class="primary" value="download">下载当前美术资源</button></footer>
        </form>`;
        document.body.append(dialog);
        const finish = () => {
            uiPreferences.setItem(promptedKey, '1');
            signal?.removeEventListener('abort', onAbort);
            dialog.remove();
        };
        const onAbort = () => {
            if (dialog.open) dialog.close('skip');
            else finish();
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        dialog.addEventListener('close', () => {
            const accepted = dialog.returnValue === 'download';
            finish();
            if (accepted) void update(game);
        });
        dialog.showModal();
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
        const folderButton = document.createElement('button');
        folderButton.type = 'button';
        folderButton.className = 'settings-item dropdown-choice';
        folderButton.setAttribute('role', 'menuitem');
        folderButton.textContent = '查看当前美术资源';
        folderButton.title = '在资源管理器中打开当前游戏的美术资源文件夹';
        folderButton.onclick = async () => {
            const result = await api.invoke('art-open-folder', game).catch(() => null);
            if (!result?.success) animationMessage(false, result?.message || '无法打开美术资源文件夹。');
        };
        const firstDivider = menu.querySelector('.settings-divider');
        if (firstDivider) firstDivider.before(button, folderButton);
        else menu.append(button, folderButton);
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
                <small>扫描结束后，由您确认哪些游戏加入游戏库。</small></span></label>
            <label class="welcome-art-toggle"><input type="checkbox" name="art"><span><b>提前下载抽卡美术资源</b>
                <small>包含角色、武器等，按游戏保存在数据目录。跳过后仍会按需加载。<em>正在计算下载量…</em></small></span></label>
            <div class="welcome-art-games" role="group" aria-label="选择要下载美术资源的游戏" hidden></div>
            <footer><button value="skip">跳过</button><button class="primary" value="apply">完成设置</button></footer>
        </form>`;
        document.body.append(dialog);
        const artToggle = dialog.querySelector('[name=art]');
        const artGames = dialog.querySelector('.welcome-art-games');
        const estimateText = dialog.querySelector('em');
        artGames.innerHTML = Object.entries(games).map(([key, name]) =>
            `<label class="welcome-art-game"><input type="checkbox" name="art-game" value="${key}" checked>` +
            `<span><b>${name}</b><small data-art-size="${key}">…</small></span></label>`).join('');
        const plans = {};
        let plansReady = false;
        const motion = matchMedia('(prefers-reduced-motion: reduce)');
        let sizeAnimation = null;
        function resizeWelcome(change) {
            const from = dialog.getBoundingClientRect().height;
            const previous = sizeAnimation;
            sizeAnimation = null;
            previous?.cancel();
            dialog.classList.remove('is-resizing');
            change();
            const to = dialog.getBoundingClientRect().height;
            if (motion.matches || Math.abs(to - from) < 1) return;
            dialog.classList.add('is-resizing');
            const animation = dialog.animate([{ height: from + 'px' }, { height: to + 'px' }],
                { duration: 260, easing: 'cubic-bezier(.22,.75,.25,1)' });
            sizeAnimation = animation;
            animation.onfinish = () => {
                if (sizeAnimation !== animation) return;
                sizeAnimation = null;
                dialog.classList.remove('is-resizing');
            };
            animation.oncancel = () => {
                if (sizeAnimation === animation) dialog.classList.remove('is-resizing');
            };
        }
        function updateArtEstimate() {
            const hideGames = !artToggle.checked;
            if (artGames.hidden !== hideGames) {
                resizeWelcome(() => { artGames.hidden = hideGames; });
                if (!hideGames && !motion.matches) {
                    artGames.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }],
                        { duration: 180, easing: 'ease-out' });
                }
            }
            for (const game of Object.keys(games)) {
                const node = artGames.querySelector(`[data-art-size="${game}"]`);
                const info = plans[game];
                node.textContent = !plansReady ? '正在计算…' : !info ? '核对失败' : ArtProgress.estimate(info);
            }
            if (!plansReady) {
                estimateText.textContent = '正在计算下载量…';
                return;
            }
            if (!artToggle.checked) {
                estimateText.textContent = '选择常玩的游戏，跳过后会按需加载。';
                return;
            }
            const chosen = [...artGames.querySelectorAll('input:checked')].map(input => input.value);
            if (!chosen.length) {
                estimateText.textContent = '请至少选择一个游戏。';
                return;
            }
            const summary = { totalBytes: 0, count: 0, unknown: 0 };
            for (const game of chosen) {
                const info = plans[game] || {};
                for (const key of Object.keys(summary)) summary[key] += info[key] || 0;
            }
            estimateText.textContent = '预计下载 ' + ArtProgress.estimate(summary);
        }
        artToggle.addEventListener('change', updateArtEstimate);
        artGames.addEventListener('change', updateArtEstimate);
        updateArtEstimate();
        Promise.all(Object.keys(games).map(async game => {
            try {
                plans[game] = await api.invoke('art-estimate', game);
            } catch {
                plans[game] = null;
            }
        })).then(() => {
            plansReady = true;
            updateArtEstimate();
        }).catch(() => {
            plansReady = true;
            updateArtEstimate();
        });
        dialog.onclose = () => {
            const apply = dialog.returnValue === 'apply';
            const scan = apply && dialog.querySelector('[name=scan]').checked;
            const art = apply && artToggle.checked;
            const chosen = art ? [...artGames.querySelectorAll('input:checked')]
                .map(input => input.value).filter(game => Object.hasOwn(games, game)) : [];
            uiPreferences.setItem(welcomeKey, '1');
            dialog.remove();
            if (chosen.length) {
                uiPreferences.setItem('art.keepUpdated', '1');
                uiPreferences.setItem('art.games', JSON.stringify(chosen));
                void downloadSelected(chosen);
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
            const selected = selectedGames();
            if (selected.length) setTimeout(() => downloadSelected(selected, true), 8000);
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
    return { onboard, attach, promptDownload, games, busy: () => [...active.values()].some(Boolean) };
})();
