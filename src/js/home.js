window.homeInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);

    window.addEventListener('library-detected', () => { loadGameData(); loadAnalysis(true); }, { signal });

    // 渲染游戏列表
    function renderGameList(gameData) {
        const container = byId('game-list-container');
        container.replaceChildren();
        if (!gameData?.length) {
            const empty = document.createElement('div');
            empty.className = 'home-empty';
            empty.innerHTML = `
                <div class="home-empty-icon" aria-hidden="true">＋</div>
                <h3>游戏库还是空的</h3>
                <p>可以自动识别这台电脑上已安装的热门游戏，也可以前往「游戏库」手动录入。</p>
                <button type="button" class="home-empty-detect">自动识别游戏</button>
                <small>支持热门二游、网游与 Steam / Epic 单机游戏</small>
            `;
            empty.querySelector('.home-empty-detect').addEventListener('click', () => {
                if (!window.GameDetect) return;
                window.GameDetect.open({
                    onAdded: () => {
                        loadGameData();
                        loadAnalysis(true);
                    }
                });
            }, { signal });
            container.append(empty);
            return;
        }

        const runningGames = gameData.filter(game => game.isRunning);
        const notRunningGames = gameData.filter(game => !game.isRunning);

        const sortedGameData = [...runningGames, ...notRunningGames];

        sortedGameData.forEach(game => {
            const gameItem = document.createElement('div');
            gameItem.classList.add('game-item');
            gameItem.style.position = 'relative';

            const progressColor = game.isRunning ? 'rgba(187,253,140,0.7)' : 'rgba(204, 204, 204,0.4)';

            gameItem.innerHTML = `
                <img alt="" class="game-poster">
                <div class="game-info">
                    <h4></h4>
                    ${game.isRunning || game.starting ? '<small style="color:var(--surface-accent)">' + (game.isRunning ? '● 正在游戏' : '启动中…') + '</small>' : ''}
                    <p><span>今日</span><strong>${(game.today_time / 3600).toFixed(1)} h</strong></p>
                    <p><span>累计</span><strong>${(game.total_time / 3600).toFixed(1)} h</strong></p>
                    <p><span>近两周</span><strong>${(game.two_weeks_time / 3600).toFixed(1)} h</strong></p>
                    <div class="progress-bar">
                        <div class="progress" style="background-color: ${progressColor};"></div>
                    </div>
                </div>
                <div class="launch-hint">再次点击即可启动游戏</div> <!-- 提示信息 -->
            `;

            const title = gameItem.querySelector('h4');
            title.title = title.textContent = game.name;
            const poster = gameItem.querySelector('img');
            poster.src = window.electronAPI.filePathToURL(game.poster_vertical || './assets/poster_vertical.webp');
            if (game.poster_vertical) NekoArtworkCrop.apply(poster, game.artwork_crops, 'poster_vertical');
            const hint = gameItem.querySelector('.launch-hint');
            let confirmTimer;
            gameItem.addEventListener('click', async () => {
                if (game.isRunning || game.starting) return;
                if (!confirmTimer) {
                    hint.classList.add('visible');
                    confirmTimer = setTimeout(() => {
                        hint.classList.remove('visible');
                        confirmTimer = null;
                    }, 1500);
                    return;
                }
                clearTimeout(confirmTimer);
                confirmTimer = null;
                game.starting = true;
                hint.textContent = '启动中…';
                try {
                    await window.electronAPI.launchGame(game.id);
                } catch {
                    game.starting = false;
                    hint.textContent = '再次点击即可启动游戏';
                    hint.classList.remove('visible');
                    if (!signal.aborted) animationMessage(false, '启动失败，请检查游戏路径。');
                }
            });
            container.appendChild(gameItem);
        });
    }

    // 加载游戏数据
    let gameRequest = 0;
    function loadGameData(runningStatus) {
        if (runningStatus?.some(row => row.timedOut)) animationMessage(false, '一分钟内未检测到游戏进程，请检查启动路径。');
        const request = ++gameRequest;
        const list = byId('game-list-container');
        if (!list.children.length) list.setAttribute('aria-busy', 'true');
        window.electronAPI.getGameTimeData()
            .then((gameData) => {
                if (signal.aborted || request !== gameRequest) return;
                if (runningStatus) {
                    gameData.forEach(game => {
                        const status = runningStatus.find(status => status.id === game.id);
                        game.isRunning = status?.isRunning;
                        game.starting = status?.starting;
                    });
                }
                renderGameList(gameData);
                if (runningStatus?.some(game => game.isRunning)) {
                    const today = gameData.reduce((seconds, game) => seconds + game.today_time, 0);
                    byId('total-time-today').textContent = '今日总时长：' + (today / 3600).toFixed(1) + ' h';
                }
            })
            .catch(err => console.error("Error loading game data:", err))
            .finally(() => { if (request === gameRequest) list.removeAttribute('aria-busy'); });
    }

    function displayAnalysisData(todayData, yesterdayData, todayUpdatedAt) {
        const todayTimeElement = byId('total-time-today');
        const yesterdayTimeElement = byId('total-time-yesterday');
        const lastUpdatedElement = byId('last-updated');

        if (todayTimeElement) {
            todayTimeElement.textContent = `今日总时长：${(todayData.total_time_today / 3600).toFixed(1)} h`;
        }
        if (yesterdayTimeElement) {
            yesterdayTimeElement.textContent = `昨日总时长：${(yesterdayData.total_time_yesterday / 3600).toFixed(1)} h`;
        }
        if (lastUpdatedElement) {
            lastUpdatedElement.textContent = `数据上次更新时间：${todayUpdatedAt}`;
        }
    }

    function loadLeaderboard() {
        const leaderboard = byId('leaderboard-content');
        leaderboard.setAttribute('aria-busy', 'true');
        window.electronAPI.getLeaderboardData()
            .then(data => {
                if (signal.aborted) return;
                const leaderboardContainer = byId('leaderboard-content');
                leaderboardContainer.innerHTML = ''; // 清空旧内容
                data.forEach(game => {
                    const item = document.createElement('div');
                    item.classList.add('list-item');
                    const background = document.createElement('img');
                    background.alt = '';
                    background.className = 'list-item-bg';
                    background.src = window.electronAPI.filePathToURL(
                        game.poster_horizontal || './assets/poster_horizontal.webp');
                    if (game.poster_horizontal) {
                        NekoArtworkCrop.apply(background, game.artwork_crops, 'poster_horizontal');
                    }

                    item.innerHTML = `
                        <img alt="${game.name}" class="game-icon">
                        <div class="game-info">
                            <h4>${game.name}</h4>
                            <p class="last-run-time">最后一次运行时间：${game.end_time ? new Date(game.end_time).toLocaleString() : '—'}</p>
                            <p class="total-time">总时长：${(game.total_time / 3600).toFixed(1)} 小时</p>
                        </div>
                    `;
                    const icon = item.querySelector('.game-icon');
                    icon.src = window.electronAPI.filePathToURL(game.icon || './assets/icon.png');
                    if (game.icon) NekoArtworkCrop.apply(icon, game.artwork_crops, 'icon');
                    item.prepend(background);
                    leaderboardContainer.appendChild(item);
                });
            })
            .catch(err => console.error("Error loading leaderboard data:", err))
            .finally(() => leaderboard.removeAttribute('aria-busy'));
    }


    let logPage = 0;
    let logRequest = 0;
    let logLoading = false;
    let logDone = false;
    function loadLogData(reset = false) {
        const logContainer = byId('log-content');
        if (reset) {
            logContainer.replaceChildren();
            logPage = 0;
            logDone = false;
            logRequest++;
            logLoading = false;
        }
        if (logLoading || logDone) return;
        logLoading = true;
        logContainer.setAttribute('aria-busy', 'true');
        const request = ++logRequest;
        window.electronAPI.getLogData(logPage)
            .then(logs => {
                if (signal.aborted || request !== logRequest) return;
                logDone = logs.length < 20;
                logContainer.append(...logs.map(log => createPlayLog(log)));
                logPage += 1;
            })
            .catch(err => console.error("Error loading log data:", err))
            .finally(() => { if (request === logRequest) { logLoading = false; logContainer.removeAttribute('aria-busy'); } });
    }


    const tabs = root.querySelectorAll('.tab-button');
    const rail = root.querySelector('.tabs-container');
    function trackTab() {
        const current = rail.querySelector('.active');
        rail.style.setProperty('--tab-x', current.offsetLeft + 'px');
        rail.style.setProperty('--tab-size', current.offsetWidth + 'px');
    }
    trackTab();
    const tabObserver = new ResizeObserver(trackTab);
    tabs.forEach(tab => tabObserver.observe(tab));
    signal.addEventListener('abort', () => tabObserver.disconnect(), {once:true});
    tabs.forEach(button => button.addEventListener('click', () => {
        tabs.forEach(tab => {
            const active = tab === button;
            tab.classList.toggle('active', active);
            const section = byId(tab.dataset.tab);
            section.hidden = !active;
            section.classList.toggle('active', active);
        });
        trackTab();
        root.querySelector('.home-scroll').scrollTop = 0;
        fadePageIn(byId(button.dataset.tab));
        if (button.dataset.tab === 'log') loadLogData(true);
        if (button.dataset.tab === 'leaderboard') loadLeaderboard();
    }));

    const scroll = root.querySelector('.home-scroll');
    scroll.addEventListener('scroll', () => {
        if (!byId('log').hidden && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 50) {
            loadLogData();
        }
    });

    const unsubscribe = window.electronAPI.onRunningStatusUpdated(loadGameData);
    signal.addEventListener('abort', unsubscribe, { once: true });
    loadGameData();
    window.electronAPI.send('request-running-status');

    let revision = 0;
    let analysis;
    const refreshButton = byId('refresh-button');
    function render() {
        if (analysis && !signal.aborted) renderHomeCharts(root, analysis);
    }

    async function loadAnalysis(refresh = false) {
        const current = ++revision;
        refreshButton.disabled = true;
        refreshButton.setAttribute('aria-busy', 'true');
        refreshButton.textContent = refresh ? '刷新中…' : '加载中…';
        try {
            const api = window.electronAPI;
            const read = refresh ? api.refreshAnalysisData : api.getAnalysisData;
            const types = ['today_total_time', 'yesterday_total_time', 'weekly_game_time',
                'monthly_trend', 'half_year_distribution', 'total_time_distribution'];
            const [today, yesterday, weekly, monthly, byGame, total] = await Promise.all(types.map(type => read(type)));
            if (signal.aborted || current !== revision) return;
            displayAnalysisData(today.data, yesterday.data, today.updatedAt);
            analysis = { weekly: weekly.data, monthly: monthly.data, byGame: byGame.data, total: total.data };
            render();
        } catch (error) {
            if (!signal.aborted && current === revision) {
                console.error(error);
                animationMessage(false, '游戏时长加载失败，请重试。');
            }
        } finally {
            if (!signal.aborted && current === revision) {
                refreshButton.disabled = false;
                refreshButton.removeAttribute('aria-busy');
                refreshButton.textContent = '刷新';
            }
        }
    }

    ['weekly-range', 'monthly-range', 'half-year-range'].forEach(id => {
        const select = byId(id);
        const save = rangePreference('home-' + id, select);
        select.addEventListener('change', () => { save(); render(); }, { signal });
    });
    refreshButton.addEventListener('click', () => {
        loadAnalysis(true);
        window.electronAPI.send('request-running-status');
    });
    const unsubscribeData = window.electronAPI.onGameDataUpdated(() => {
        window.electronAPI.send('request-running-status');
        loadAnalysis(true);
        if (!byId('log').hidden) loadLogData(true);
        if (!byId('leaderboard').hidden) loadLeaderboard();
    });
    signal.addEventListener('abort', unsubscribeData, { once: true });
    loadAnalysis();
};
