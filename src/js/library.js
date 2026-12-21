window.NekoGameImageCrop = (() => {
    const ratios = Object.freeze({ icon: 1, poster_vertical: 2 / 3, poster_horizontal: 16 / 9 });
    const ratioFor = field => ratios[field] || 1;
    function fit(width, height, field) {
        if (!(width > 0) || !(height > 0)) return { x: 0, y: 0, w: 0, h: 0 };
        const ratio = ratioFor(field);
        let w = width, h = width / ratio;
        if (h > height) {
            h = height;
            w = height * ratio;
        }
        return { x: (width - w) / 2, y: (height - h) / 2, w, h };
    }
    function move(crop, dx, dy, width, height) {
        return {
            ...crop,
            x: Math.min(Math.max(0, crop.x + dx), Math.max(0, width - crop.w)),
            y: Math.min(Math.max(0, crop.y + dy), Math.max(0, height - crop.h))
        };
    }
    function resize(crop, handle, dx, dy, width, height, field, minWidth = 1) {
        const ratio = ratioFor(field);
        const east = handle.includes('e');
        const south = handle.includes('s');
        const anchorX = east ? crop.x : crop.x + crop.w;
        const anchorY = south ? crop.y : crop.y + crop.h;
        const availableW = Math.min(east ? width - anchorX : anchorX,
            (south ? height - anchorY : anchorY) * ratio);
        const horizontal = east ? dx : -dx;
        const vertical = south ? dy : -dy;
        const change = Math.abs(horizontal) >= Math.abs(vertical * ratio) ? horizontal : vertical * ratio;
        const minimum = Math.min(Math.max(1, minWidth), availableW);
        const w = Math.max(minimum, Math.min(availableW, crop.w + change));
        const h = w / ratio;
        return { x: east ? anchorX : anchorX - w, y: south ? anchorY : anchorY - h, w, h };
    }
    return { ratios, ratioFor, fit, move, resize };
})();

window.libraryInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);
    const api = window.electronAPI;
    const library = root.querySelector('.library');
    const wall = root.querySelector('.library-wall');
    const details = root.querySelector('.game-details');
    const recent = byId('recent-games');
    const all = byId('library-all');
    const list = byId('games-list');
    const scene = root.querySelector('.library-scene');
    const progress = root.querySelector('.poster-progress');
    const activityCache = new Map();
    const search = byId('library-search');
    const sort = byId('library-sort');
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let games = [];
    let selectedId = null;
    let detailMenuController;
    let revision = 0;
    let listRevision = 0;
    let editingId;
    let statuses = new Map();
    const stateOf = status => status?.isRunning ? 'playing' : status?.starting ? 'starting' : 'idle';

    function renderPlay() {
        const play = byId('library-play');
        if (!play) return;
        const status = statuses.get(selectedId);
        const state = stateOf(status);
        play.dataset.state = state;
        play.disabled = state !== 'idle' || !games.find(game => game.id === selectedId)?.path;
        const seconds = status?.since ? Math.max(0, Math.floor((Date.now() - status.since) / 1000)) : 0;
        const elapsed = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
            .map(value => String(value).padStart(2, '0')).join(':');
        play.querySelector('span').textContent = state === 'playing' ? '正在游戏  ' + elapsed :
            state === 'starting' ? '启动中…' : '开始游戏';
    }

    function markRunning() {
        for (const tile of recent.children) tile.dataset.state = stateOf(statuses.get(Number(tile.dataset.id)));
    }

    let refreshDetails;
    const unsubscribe = api.onRunningStatusUpdated(rows => {
        const otherChanged = rows.some(row => row.id !== selectedId &&
            !!statuses.get(row.id)?.isRunning !== row.isRunning);
        const previous = statuses.get(selectedId);
        statuses = new Map(rows.map(status => [status.id, status]));
        const current = statuses.get(selectedId);
        if (rows.some(row => row.timedOut)) animationMessage(false, '一分钟内未检测到游戏进程，请检查启动路径。');
        markRunning();
        renderPlay();
        if (otherChanged && games.length) updateRecentGames();
        if (previous?.isRunning !== current?.isRunning || previous?.saved !== current?.saved) {
            refreshDetails?.(previous?.isRunning !== current?.isRunning || previous?.since !== current?.since);
        }
    });
    api.send('request-running-status');
    const tick = setInterval(() => {
        if (statuses.get(selectedId)?.isRunning) renderPlay();
    }, 1000);
    signal.addEventListener('abort', () => {
        clearInterval(tick);
        unsubscribe();
    }, { once: true });
    const recentFirst = (a, b) => (b.last_started || '').localeCompare(a.last_started || '') || b.id - a.id;
    const reading = new IntersectionObserver(([entry]) => {
        if (!signal.aborted && entry.target.isConnected) library.classList.toggle('reading', !entry.isIntersecting);
    }, { root: details, rootMargin: '-100px 0px 0px' });
    signal.addEventListener('abort', () => reading.disconnect(), { once:true });


    function picture(game, field, fallback) {
        const img = new Image();
        img.alt = '';
        img.draggable = false;
        img.decoding = 'async';
        img.onerror = () => {
            img.onerror = null;
            img.style.objectViewBox = '';
            img.src = fallback;
        };
        const file = game[field];
        img.src = api.filePathToURL(file || fallback);
        if (file) NekoArtworkCrop.apply(img, game.artwork_crops, field);
        return img;
    }

    let posterController;
    function stopPoster() {
        posterController?.abort();
        progress.hidden = true;
    }
    signal.addEventListener('abort', stopPoster, {once:true});
    async function changePoster(game, request) {
        stopPoster();
        posterController = new AbortController();
        const posterSignal = posterController.signal;
        progress.hidden = false;
        const src = api.filePathToURL(game.poster_horizontal || game.poster_vertical || './assets/poster_horizontal.webp');
        const img = await loadPoster(src, './assets/poster_horizontal.webp', posterSignal);
        if (request !== revision || posterSignal.aborted) return;
        progress.hidden = true;
        if (!img) return;
        if (game.poster_horizontal && img.dataset.fallback !== 'true') {
            NekoArtworkCrop.apply(img, game.artwork_crops, 'poster_horizontal');
        }
        const previous = scene.lastElementChild;
        scene.append(img);
        while (scene.childElementCount > 2) scene.firstElementChild.remove();
        if (!motion.matches) {
            await img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: 'ease-out' }).finished;
        }
        previous?.remove();
    }

    function tile(game, poster) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = poster ? 'poster-tile' : 'rail-tile';
        button.dataset.id = game.id;
        button.title = game.name;
        button.setAttribute('aria-label', game.name);
        const image = poster ? picture(game, 'poster_vertical', './assets/poster_vertical.webp')
            : picture(game, 'icon', './assets/icon.png');
        if (poster) image.loading = 'lazy';
        button.append(image);
        if (poster) {
            const caption = document.createElement('span');
            const title = document.createElement('strong');
            const time = document.createElement('small');
            title.textContent = game.name;
            time.textContent = game.total_time ? (game.total_time / 3600).toFixed(1) + ' 小时' : '尚未游玩';
            caption.append(title, time);
            button.append(caption);
        }
        button.onclick = () => {
            selectGame(game.id);
            if (poster) recent.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
        };
        return button;
    }

    function renderWall() {
        const query = search.value.trim().toLowerCase();
        const matches = games.filter(game => game.name.toLowerCase().includes(query));
        const compare = {
            time: (a, b) => b.total_time - a.total_time,
            name: (a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
            added: (a, b) => b.id - a.id
        }[sort.value];
        if (compare) matches.sort(compare);
        byId('game-count').textContent = matches.length + ' 款';
        list.replaceChildren(...matches.map(game => tile(game, true)));
        if (games.length && !matches.length) list.textContent = '没有找到匹配的游戏';
        root.querySelector('.library-empty').hidden = games.length > 0;
    }

    function markSelection() {
        for (const button of recent.children) {
            button.setAttribute('aria-pressed', String(button.dataset.id === String(selectedId)));
        }
        markRunning();
        all.setAttribute('aria-pressed', String(selectedId === null));
        library.classList.toggle('browsing', selectedId === null);
    }

    // Keep the selected game and scroll position when an external launch changes the rail.
    async function updateRecentGames() {
        const request = listRevision;
        try {
            const latest = await api.loadGames();
            if (signal.aborted || request !== listRevision) return;
            for (const game of games) {
                const row = latest.find(row => row.id === game.id);
                if (row) Object.assign(game, { total_time: row.total_time, last_started: row.last_started });
            }
            games.sort(recentFirst);
            refreshRecent();
            if (wall.hidden) list.replaceChildren();
            else renderWall();
        } catch (error) {
            console.error('更新最近游玩列表失败', error);
        }
    }

    function refreshRecent() {
        const items = games.filter(game => game.last_started).slice(0, 6);
        const current = games.find(game => game.id === selectedId);
        if (current && !items.includes(current)) items.splice(5, 1, current);
        const existing = new Map([...recent.children].map(item => [item.dataset.id, item]));
        const buttons = items.map(game => {
            const cached = existing.get(String(game.id));
            const iconCrop = JSON.stringify(NekoArtworkCrop.get(game.artwork_crops, 'icon'));
            if (cached?.title === game.name && cached.dataset.icon === game.icon &&
                cached.dataset.iconCrop === iconCrop) return cached;
            const button = tile(game, false);
            button.dataset.icon = game.icon;
            button.dataset.iconCrop = iconCrop;
            return button;
        });
        if (buttons.length !== recent.childElementCount || buttons.some((button, i) => button !== recent.children[i])) {
            recent.replaceChildren(...buttons);
        }
        markSelection();
    }

    function showWall() {
        stopPoster();
        reading.disconnect();
        revision++;
        detailMenuController?.abort();
        NekoCharts.disposeWithin(details);
        details.replaceChildren();
        details.removeAttribute('aria-busy');
        details.hidden = true;
        selectedId = null;
        refreshRecent();
        wall.hidden = false;
        if (!list.childElementCount) renderWall();
        fadePageIn(wall);
    }

    async function loadGames(preferredId) {
        const request = ++listRevision;
        library.setAttribute('aria-busy', 'true');
        try {
            const loaded = await api.loadGames();
            if (signal.aborted || request !== listRevision) return;
            activityCache.clear();
            games = [...loaded].sort(recentFirst);
            list.replaceChildren();
            const initial = preferredId === undefined ? games.find(game => game.last_started)?.id : preferredId;
            if (games.some(game => game.id === initial)) selectGame(initial, true);
            else showWall();
        } catch (error) {
            if (!signal.aborted) animationMessage(false, '游戏库加载失败，请重新打开游戏库。');
        } finally {
            if (request === listRevision) library.removeAttribute('aria-busy');
        }
    }

    all.onclick = showWall;
    search.oninput = sort.onchange = renderWall;
    list.onkeydown = event => {
        if (!event.target.matches('.poster-tile')) return;
        const columns = getComputedStyle(list).gridTemplateColumns.split(' ').length;
        const shift = { ArrowDown: columns, ArrowUp: -columns, ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!shift) return;
        event.preventDefault();
        const index = [...list.children].indexOf(event.target) + shift;
        if (index < 0) all.focus();
        else list.children[index]?.focus();
    };
    byId('library-empty-detect').onclick = openGameDetection;
    root.querySelector('.recent-rail').onkeydown = event => {
        if (event.key === 'ArrowDown' && !wall.hidden) {
            event.preventDefault();
            list.firstElementChild?.focus();
            return;
        }
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const buttons = [...recent.children, all];
        const next = buttons[buttons.indexOf(event.target) + (event.key === 'ArrowLeft' ? -1 : 1)];
        if (!next) return;
        next.click();
        (selectedId === null ? all : recent.querySelector('[aria-pressed="true"]'))?.focus();
    };
    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || selectedId === null || event.defaultPrevented ||
            document.querySelector(':popover-open,dialog[open]') ||
            [...root.querySelectorAll('.modal')].some(modal => modal.offsetWidth)) return;
        showWall();
        all.focus();
    }, { signal });

    function openGameDetection() {
        if (!window.GameDetect) {
            animationMessage(false, '自动识别功能未加载，请重试。');
            return;
        }
        window.GameDetect.open({
            onAdded: () => {
                loadGames(null);
            }
        });
    }

    // 初始化函数
    function bindLibraryControls() {
        const initial = root.dataset.initialGame;
        loadGames(initial ? Number(initial) || null : undefined);

        const addMenu = mountDropdown(root.querySelector('.library-add'), byId('dropdown-menu'), signal);
        // 录入窗口按钮
        byId("add-game").addEventListener("click", () => {
            addMenu.close(true);
            editGame();
        });
        byId("detect-games").addEventListener("click", () => {
            addMenu.close(true);
            openGameDetection();
        });

    }

    function updateHero(game) {
        byId('game-name').textContent = game.name;
        byId('total-time').textContent = (game.total_time / 3600).toFixed(1);
        byId('game-rank').textContent = Number(game.rank) > 0 ? '#' + game.rank : '—';
        byId('last-played').textContent = game.last_played?.slice(0, 16) || '尚未游玩';
    }

    async function selectGame(id, rebuild = false) {
        if (selectedId === id && !rebuild) {
            details.scrollTo({ top: 0, behavior: motion.matches ? 'instant' : 'smooth' });
            return;
        }
        const request = ++revision;
        selectedId = id;
        const current = games.find(game => game.id === id);
        refreshRecent();
        library.classList.remove('reading');
        wall.hidden = true;
        details.hidden = false;
        details.scrollTop = 0;
        details.setAttribute('aria-busy', 'true');
        detailMenuController?.abort();
        NekoCharts.disposeWithin(details);
        details.replaceChildren();
        changePoster(current, request);
        try {
            const game = await api.getGameDetails(id);
            if (signal.aborted || request !== revision) return;
            if (!game) throw new Error('游戏不存在');
            details.append(byId('game-detail-template').content.cloneNode(true));
            reading.disconnect();
            reading.observe(details.querySelector('.library-hero'));
            updateHero(game);
            const tool = analysisTool(game);
            const toolbar = details.querySelector('.library-tools');
            toolbar.hidden = !tool;
            if (tool) byId('library-analysis').onclick = () =>
                window.dispatchEvent(new CustomEvent('open-analysis', {detail: tool}));
            detailMenuController = new AbortController();
            const detailSignal = AbortSignal.any([signal, detailMenuController.signal]);
            const muteButton = byId('background-mute');
            const applyMuteState = enabled => {
                muteButton.setAttribute('aria-checked', String(enabled));
                muteButton.classList.toggle('is-on', enabled);
            };
            applyMuteState(Boolean(game.background_mute));
            muteButton.onclick = async () => {
                if (muteButton.disabled) return;
                const enabled = muteButton.getAttribute('aria-checked') !== 'true';
                muteButton.disabled = true;
                try {
                    const result = await api.setGameBackgroundMute(id, enabled);
                    if (!result?.success) throw new Error(result?.message || '保存后台静音设置失败。');
                    if (detailSignal.aborted) return;
                    applyMuteState(enabled);
                    const item = games.find(gameItem => gameItem.id === id) || current;
                    if (item) item.background_mute = enabled ? 1 : 0;
                    const status = statuses.get(id);
                    const running = Boolean(status?.isRunning || status?.starting);
                    if (enabled) animationMessage(true, '已开启' + game.name + '后台静音');
                    else if (!running) animationMessage(false, '已关闭' + game.name + '后台静音\n游戏当前未启动，未更改声音设置');
                    else animationMessage(true, '已关闭「' + game.name + '」后台静音');
                } catch (error) {
                    if (!detailSignal.aborted) animationMessage(false, error?.message || '保存后台静音设置失败。');
                } finally {
                    if (!detailSignal.aborted) muteButton.disabled = false;
                }
            };
            const menu = mountDropdown(byId('game-options'), byId('game-menu'), detailSignal);
            byId('edit-game').onclick = () => {
                menu.close(true);
                editGame(game);
            };
            byId('delete-game').onclick = () => {
                menu.close(true);
                deleteGame(id);
            };
            const play = byId('library-play');
            renderPlay();
            play.onclick = async () => {
                play.disabled = true;
                play.dataset.state = 'starting';
                play.querySelector('span').textContent = '启动中…';
                try {
                    await api.launchGame(id);
                } catch {
                    if (!detailSignal.aborted) {
                        renderPlay();
                        animationMessage(false, '启动失败，请检查游戏路径。');
                    }
                }
            };
            const activity = details.querySelector('.library-activity');
            byId('library-jump').onclick = () => details.scrollTo({
                top: activity.offsetTop, behavior: motion.matches ? 'instant' : 'smooth'
            });
            let refreshId = 0;
            async function refreshHero(reorder = true) {
                const seq = ++refreshId;
                const updated = await api.getGameDetails(id);
                if (detailSignal.aborted || seq !== refreshId || !updated) return;
                updateHero(updated);
                current.total_time = updated.total_time;
                current.last_started = updated.last_started;
                if (reorder) {
                    games.sort(recentFirst);
                    list.replaceChildren();
                    refreshRecent();
                }
            }
            const reloadActivity = mountLibraryActivity(activity, { ...game, id }, detailSignal, refreshHero, activityCache);
            let lastStats = Date.now();
            refreshDetails = changed => {
                refreshHero(changed).catch(console.error);
                if (changed || Date.now() - lastStats >= 60000) {
                    lastStats = Date.now();
                    reloadActivity();
                }
            };
            detailSignal.addEventListener('abort', () => { refreshDetails = null; }, { once: true });
            if (!motion.matches) {
                details.querySelectorAll('#game-name, .hero-facts, .hero-actions, .library-overview').forEach((node,i) =>
                    node.animate([{ opacity:0, transform:'translateY(7px)' }, { opacity:1, transform:'none' }],
                        { duration:250, delay:i*32, easing:'cubic-bezier(.2,.76,.22,1)', fill:'backwards' }));
            }
        } catch (error) {
            if (!signal.aborted && request === revision) {
                showWall();
                animationMessage(false, '无法读取游戏详情，请重试。');
                console.error(error);
            }
        } finally {
            if (request === revision) details.removeAttribute('aria-busy');
        }
    }

    async function deleteGame(gameId) {
        const name = games.find(game => game.id === gameId)?.name;
        const confirmed = await confirmAction(
            '将移除《' + name + '》在 NekoGame 中的游戏库条目、游玩记录与时长统计。\n\n不会卸载游戏',
            '从游戏库移除？', '移除游戏');
        if (!confirmed || signal.aborted) return;
        try {
            await api.deleteGame(gameId);
            if (signal.aborted) return;
            animationMessage(true, '已从游戏库移除');
            await loadGames(null);
        } catch (error) {
            animationMessage(false, '移除游戏失败，请重试');
        }
    }

    const editor = byId('game-editor');
    const nameInput = byId('game-name-input');
    const pathInput = byId('game-path');
    const artwork = editor.querySelectorAll('[data-field]');
    const save = editor.querySelector('[type=submit]');
    const cropper = byId('image-cropper');
    const cropImage = byId('image-cropper-image');
    const cropBox = byId('image-cropper-box');
    const cropApply = byId('image-cropper-apply');
    const cropOutput = byId('image-cropper-output');
    const fieldLabels = { icon: '图标', poster_vertical: '竖版海报', poster_horizontal: '横版背景' };
    let cropState = null;
    let cropDrag = null;

    function preview(button, path, crop) {
        button.dataset.path = path;
        if (crop) button.dataset.crop = JSON.stringify(crop);
        else delete button.dataset.crop;
        const src = path.startsWith('./assets/') ? path : api.filePathToURL(path);
        button.style.backgroundImage = 'url("' + src + '")';
        NekoArtworkCrop.background(button, crop || null);
    }

    function placeCropBox() {
        const state = cropState;
        if (!state?.crop || !cropImage.naturalWidth || !cropImage.naturalHeight) return;
        const imageRect = cropImage.getBoundingClientRect();
        const stageRect = cropper.querySelector('.cropper-stage').getBoundingClientRect();
        const scaleX = imageRect.width / cropImage.naturalWidth;
        const scaleY = imageRect.height / cropImage.naturalHeight;
        cropBox.style.left = (imageRect.left - stageRect.left + state.crop.x * scaleX) + 'px';
        cropBox.style.top = (imageRect.top - stageRect.top + state.crop.y * scaleY) + 'px';
        cropBox.style.width = (state.crop.w * scaleX) + 'px';
        cropBox.style.height = (state.crop.h * scaleY) + 'px';
        cropOutput.textContent = Math.round(state.crop.w) + ' × ' + Math.round(state.crop.h);
    }

    function openCropper(field, path, initialCrop) {
        return new Promise(resolve => {
            const state = { field, path, resolve, crop: null, savedCrop: null };
            cropState = state;
            cropDrag = null;
            byId('image-cropper-title').textContent = '裁剪 · ' + (fieldLabels[field] || '图片');
            byId('image-cropper-ratio').textContent = field === 'icon' ? '1 : 1' :
                field === 'poster_vertical' ? '2 : 3' : '16 : 9';
            cropApply.disabled = true;
            cropApply.textContent = '应用裁剪';
            cropBox.hidden = true;
            cropOutput.textContent = '';
            cropImage.removeAttribute('src');
            cropImage.onload = () => {
                if (cropState !== state) return;
                const width = cropImage.naturalWidth, height = cropImage.naturalHeight;
                state.crop = initialCrop
                    ? { x: initialCrop.x * width, y: initialCrop.y * height, w: initialCrop.w * width, h: initialCrop.h * height }
                    : window.NekoGameImageCrop.fit(width, height, field);
                cropBox.hidden = false;
                cropApply.disabled = false;
                placeCropBox();
                // The auto-sized stage can settle one frame after the image loads.
                requestAnimationFrame(() => { if (cropState === state) placeCropBox(); });
            };
            cropImage.onerror = () => {
                if (cropState !== state) return;
                dismissDialog(cropper, 'cancel');
                animationMessage(false, '无法读取这张图片，请选择其他图片');
            };
            cropImage.src = api.filePathToURL(path);
            cropper.returnValue = 'cancel';
            cropper.showModal();
        });
    }

    cropper.addEventListener('close', () => {
        const state = cropState;
        cropState = null;
        cropDrag = null;
        cropImage.onload = null;
        cropImage.onerror = null;
        cropImage.removeAttribute('src');
        cropBox.hidden = true;
        const result = state && cropper.returnValue === 'apply' ? state.savedCrop : null;
        state?.resolve(result || null);
    });
    byId('image-cropper-cancel').onclick = () => dismissDialog(cropper, 'cancel');
    byId('image-cropper-reset').onclick = () => {
        if (!cropState?.crop) return;
        cropState.crop = window.NekoGameImageCrop.fit(cropImage.naturalWidth, cropImage.naturalHeight, cropState.field);
        placeCropBox();
    };
    cropBox.addEventListener('pointerdown', event => {
        if (!cropState?.crop || event.button !== 0) return;
        const rect = cropImage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        cropDrag = {
            pointerId: event.pointerId,
            handle: event.target.closest?.('[data-crop-handle]')?.dataset.cropHandle || null,
            startX: event.clientX,
            startY: event.clientY,
            crop: { ...cropState.crop },
            scaleX: cropImage.naturalWidth / rect.width,
            scaleY: cropImage.naturalHeight / rect.height
        };
        cropBox.setPointerCapture(event.pointerId);
        event.preventDefault();
    });
    cropBox.addEventListener('pointermove', event => {
        if (!cropDrag || !cropState?.crop || event.pointerId !== cropDrag.pointerId) return;
        const dx = (event.clientX - cropDrag.startX) * cropDrag.scaleX;
        const dy = (event.clientY - cropDrag.startY) * cropDrag.scaleY;
        cropState.crop = cropDrag.handle
            ? window.NekoGameImageCrop.resize(cropDrag.crop, cropDrag.handle, dx, dy,
                cropImage.naturalWidth, cropImage.naturalHeight, cropState.field, 18 * cropDrag.scaleX)
            : window.NekoGameImageCrop.move(cropDrag.crop, dx, dy, cropImage.naturalWidth, cropImage.naturalHeight);
        placeCropBox();
    });
    const stopCropDrag = event => {
        if (!cropDrag || event.pointerId !== cropDrag.pointerId) return;
        cropDrag = null;
        try { cropBox.releasePointerCapture(event.pointerId); } catch { /* 指针已经释放 */ }
    };
    cropBox.addEventListener('pointerup', stopCropDrag);
    cropBox.addEventListener('pointercancel', stopCropDrag);
    cropApply.onclick = () => {
        const state = cropState;
        if (!state?.crop) return;
        const { naturalWidth: width, naturalHeight: height } = cropImage;
        const round = number => Math.round(number * 1e6) / 1e6;
        state.savedCrop = {
            x: round(state.crop.x / width), y: round(state.crop.y / height),
            w: round(state.crop.w / width), h: round(state.crop.h / height)
        };
        cropper.close('apply');
    };
    const cropObserver = new ResizeObserver(placeCropBox);
    cropObserver.observe(cropper.querySelector('.cropper-stage'));
    signal.addEventListener('abort', () => cropObserver.disconnect(), { once: true });

    function editGame(game) {
        editingId = game ? selectedId : null;
        byId('game-editor-title').textContent = game ? '编辑游戏' : '添加游戏';
        save.textContent = game ? '保存更改' : '添加到游戏库';
        nameInput.value = game?.name || '';
        pathInput.value = game?.path || '';
        artwork.forEach(button => {
            const field = button.dataset.field;
            preview(button, game?.[field] || './assets/' + field + (field === 'icon' ? '.png' : '.webp'),
                NekoArtworkCrop.get(game?.artwork_crops, field));
        });
        editor.showModal();
    }

    byId('close-editor').onclick = () => dismissDialog(editor);
    artwork.forEach(button => {
        button.onclick = async () => {
            const previous = button.dataset.path;
            let previousCrop = null;
            try { previousCrop = NekoArtworkCrop.normalize(JSON.parse(button.dataset.crop || 'null')); } catch { /* 无裁剪 */ }
            const path = await api.selectImageFile();
            if (!path) return;
            const crop = await openCropper(button.dataset.field, path,
                previous && path.toLowerCase() === previous.toLowerCase() ? previousCrop : null);
            if (crop) preview(button, path, crop);
        };
    });
    byId('browse-path').onclick = async () => {
        const path = await api.openFile();
        if (!path) return;
        pathInput.value = path;
        if (!nameInput.value.trim()) nameInput.value = path.split(/[\\/]/).pop().replace(/\.exe$/i, '');
    };
    byId('game-form').onsubmit = async event => {
        event.preventDefault();
        if (save.disabled) return;
        if (!nameInput.value.trim()) return nameInput.focus();
        if (!pathInput.value) return byId('browse-path').click();
        const game = { name: nameInput.value.trim(), path: pathInput.value };
        const crops = {};
        artwork.forEach(button => {
            const field = button.dataset.field;
            game[field] = button.dataset.path;
            try {
                const crop = NekoArtworkCrop.normalize(JSON.parse(button.dataset.crop || 'null'));
                if (crop) crops[field] = crop;
            } catch { /* 无裁剪 */ }
        });
        game.artwork_crops = Object.keys(crops).length ? JSON.stringify(crops) : '';
        save.disabled = true;
        try {
            let id = editingId;
            if (id != null) await api.updateGame({ ...game, id });
            else id = await api.addGame(game);
            if (signal.aborted) return;
            dismissDialog(editor);
            animationMessage(true, editingId != null ? '游戏已更新' : '已添加到游戏库');
            loadGames(id);
        } catch (error) {
            save.textContent = '重试保存';
            pathInput.focus();
            byId('game-editor-title').textContent = /已存在|UNIQUE/.test(error.message) ? '此游戏已在库中' : '保存失败，请检查游戏路径';
        } finally {
            save.disabled = false;
        }
    };

    bindLibraryControls();
};
