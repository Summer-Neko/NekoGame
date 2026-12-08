window.homeInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);

    // 渲染游戏列表
    function renderGameList(gameData) {
        const container = byId('game-list-container');
        container.replaceChildren();
        if (!gameData?.length) {
            container.textContent = '请在游戏库添加游戏。';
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
                <img src="${game.poster_vertical || './assets/poster_vertical.webp'}" alt="${game.name}" class="game-poster">
                <div class="game-info">
                    <h4 title="${game.name}">${game.name}</h4>
                    <p><span>今日</span><strong>${(game.today_time / 3600).toFixed(1)} h</strong></p>
                    <p><span>累计</span><strong>${(game.total_time / 3600).toFixed(1)} h</strong></p>
                    <p><span>近两周</span><strong>${(game.two_weeks_time / 3600).toFixed(1)} h</strong></p>
                    <div class="progress-bar">
                        <div class="progress" style="background-color: ${progressColor};"></div>
                    </div>
                </div>
                <div class="launch-hint hidden">再次点击即可启动游戏</div> <!-- 提示信息 -->
            `;

            let hasClickedOnce = false;
            let hintTimeout;

            gameItem.addEventListener('click', () => {
                const launchHint = gameItem.querySelector('.launch-hint');

                if (!hasClickedOnce) {
                    hasClickedOnce = true;
                    // 显示启动提示
                    launchHint.classList.remove('hidden');
                    launchHint.classList.add('fade-in');

                    // 设置提示淡出动画
                    hintTimeout = setTimeout(() => {
                        launchHint.classList.remove('fade-in');
                        launchHint.classList.add('fade-out');
                        setTimeout(() => {
                            launchHint.classList.add('hidden');
                            launchHint.classList.remove('fade-out');
                            hasClickedOnce = false; // 重置点击状态
                        }, 500);
                    }, 1000); // 提示显示1秒

                } else {
                    launchGame(game, launchHint);
                    setTimeout(() => {
                            launchHint.classList.add('hidden');
                            launchHint.classList.remove('fade-out');
                            hasClickedOnce = false; // 重置点击状态
                    }, 1000);
                }
            });
            container.appendChild(gameItem);
        });
    }





    // 加载游戏数据
    let gameRequest = 0;
    function loadGameData(runningStatus) {
        const request = ++gameRequest;
        const list = byId('game-list-container');
        if (!list.children.length) list.setAttribute('aria-busy', 'true');
        window.electronAPI.getGameTimeData()
            .then((gameData) => {
                if (signal.aborted || request !== gameRequest) return;
                if (runningStatus) {
                    gameData.forEach(game => {
                        const status = runningStatus.find(status => status.id === game.id);
                        game.isRunning = status ? status.isRunning : false;
                    });
                }
                renderGameList(gameData);
            })
            .catch(err => console.error("Error loading game data:", err))
            .finally(() => { if (request === gameRequest) list.removeAttribute('aria-busy'); });
    }

    function launchGame(game, launchHint) {
        // 检查游戏是否已经在运行
        if (game.isRunning) {
            animationMessage(false, `${game.name} 正在运行中\n请勿重复点击`)
            return;
        }
        // 调用主进程中的 launch-game
        window.electronAPI.launchGame(game.path)
            .then(() => {
                console.log(`成功启动 ${game.name}`);
                animationMessage(true, `已启动 ${game.name}, 请等待`)
            })
            .catch((error) => {
                console.error(`无法启动 ${game.name}:`, error);
                animationMessage(false ,`无法启动 ${game.name}\n请检查路径是否正确。`)
            });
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
                    const backgroundImage = game.poster_horizontal
                        ? `url('${window.electronAPI.filePathToURL(game.poster_horizontal)}')`
                        : `url('./assets/poster_horizontal.webp')`;
                    item.style.backgroundImage = backgroundImage;

                    item.innerHTML = `
                        <img src="${game.icon || './assets/icon.png'}" alt="${game.name}" class="game-icon">
                        <div class="game-info">
                            <h4>${game.name}</h4>
                            <p class="last-run-time">最后一次运行时间：${game.end_time ? new Date(game.end_time).toLocaleString() : '—'}</p>
                            <p class="total-time">总时长：${(game.total_time / 3600).toFixed(1)} 小时</p>
                        </div>
                    `;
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
    tabs.forEach(button => button.addEventListener('click', () => {
        tabs.forEach(tab => {
            const active = tab === button;
            tab.classList.toggle('active', active);
            const section = byId(tab.dataset.tab);
            section.hidden = !active;
            section.classList.toggle('active', active);
        });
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

    ['weekly-range', 'monthly-range', 'half-year-range'].forEach(id => byId(id).addEventListener('change', render));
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
