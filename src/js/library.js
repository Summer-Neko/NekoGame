window.libraryInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);
    let detailMenuController;

    // 加载游戏列表
    async function loadGames() {
        const gameList = byId('games-list');
        gameList.setAttribute('aria-busy', 'true');
        try {
            const games = await window.electronAPI.loadGames();
            if (signal.aborted) return;

            const gamesList = byId("games-list");
            if (games.length === 0) {
                gamesList.innerHTML = "<p>请添加游戏</p>";
                showNoGamesMessage();
            } else {
                gamesList.innerHTML = games.map(game => `
                    <div class="list-item game-item" data-game-id="${game.id}"
                         style="background-image: url('${window.electronAPI.filePathToURL(game.poster_horizontal) || './assets/poster_horizontal.webp'}');">
                        <img src="${window.electronAPI.filePathToURL(game.icon) || './assets/icon.png'}" class="game-icon" alt="${game.name}">
                        <div class="game-info">
                            <h4>${game.name}</h4>
                        </div>
                    </div>
                `).join("");
                selectGame(games[0].id); // 默认选择第一个游戏
                setupGameClickEvents(); // 绑定点击事件
            }
            byId("game-count").textContent = `${games.length} 个游戏`;
        } catch (error) {
            console.error("Error loading games:", error);
        } finally {
            gameList.removeAttribute('aria-busy');
        }
    }


    function showNoGamesMessage() {
        const detailsContainer = root.querySelector(".game-details");
        if (detailsContainer) {
            detailRequest++;
            detailMenuController?.abort();
            NekoCharts.disposeWithin(detailsContainer);
            detailsContainer.innerHTML = "<p>请先添加游戏</p>";
        } else {
            console.error("Details container not found.");
        }
    }

    // 初始化函数
    function libraryInit() {
        loadGames();

        const addMenu = mountDropdown(root.querySelector('.game-list-header .menu-button'), byId('dropdown-menu'), signal);
        // 录入窗口按钮
        byId("add-game").addEventListener("click", () => {
            addMenu.close(true);
            closeEditGameModal(); // 确保关闭编辑窗口
            openModal(byId("add-game-modal"));
            resetForm();
        });

        // 事件委托：绑定到容器元素（例如 .game-details）上


        // 关闭录入窗口
        byId("close-modal").addEventListener("click", () => {
            closeModal(byId("add-game-modal"));
        });

        // 关闭编辑窗口
        byId("close-edit-modal").addEventListener("click", () => {
            closeModal(byId("edit-game-modal"));
        });

        // 录入模态窗口的图片选择
        byId("icon-preview").addEventListener("click", async () => {
            const filePath = await window.electronAPI.selectImageFile();
            if (filePath) {
                byId("icon-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(filePath)})`;
                byId("game-icon").dataset.filePath = filePath;
            }
        });


        byId("poster-vertical-preview").addEventListener("click", async () => {
            const filePath = await window.electronAPI.selectImageFile();
            if (filePath) {
                byId("poster-vertical-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(filePath)})`;
                byId("game-poster-vertical").dataset.filePath = filePath;
            }
        });

        byId("poster-horizontal-preview").addEventListener("click", async () => {
            const filePath = await window.electronAPI.selectImageFile();
            if (filePath) {
                byId("poster-horizontal-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(filePath)})`;
                byId("game-poster-horizontal").dataset.filePath = filePath;
            }
        });


        // 录入模态窗口路径选择
        byId("browse-path").addEventListener("click", async () => {
            const filePath = await window.electronAPI.openFile();
            if (filePath) byId("game-path").value = filePath;
        });

        //编辑功能
        // 编辑模态窗口的图片选择
        byId("edit-icon-preview").addEventListener("click", async () => {
            const filePath = await window.electronAPI.selectImageFile();
            if (filePath) {
                byId("edit-icon-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(filePath)})`;
                byId("edit-game-icon").dataset.filePath = filePath;
            }
        });

        byId("edit-poster-vertical-preview").addEventListener("click", async () => {
            const filePath = await window.electronAPI.selectImageFile();
            if (filePath) {
                byId("edit-poster-vertical-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(filePath)})`;
                byId("edit-game-poster-vertical").dataset.filePath = filePath;
            }
        });

        byId("edit-poster-horizontal-preview").addEventListener("click", async () => {
            const filePath = await window.electronAPI.selectImageFile();
            if (filePath) {
                byId("edit-poster-horizontal-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(filePath)})`;
                byId("edit-game-poster-horizontal").dataset.filePath = filePath;
            }
        });

        // 编辑模态窗口路径选择
        byId("edit-browse-path").addEventListener("click", async () => {
            const filePath = await window.electronAPI.openFile();
            if (filePath) byId("edit-game-path").value = filePath;
        });
    }

    // 重置表单
    function resetForm() {
        byId("game-name-input").value = '';
        byId("game-path").value = '';
        byId("icon-preview").style.backgroundImage = "url('./assets/icon.png')";
        byId("poster-vertical-preview").style.backgroundImage = "url('./assets/poster_vertical.webp')";
        byId("poster-horizontal-preview").style.backgroundImage = "url('./assets/poster_horizontal.webp')";
    }

    // 显示录入成功提示
    function showSuccessMessage() {
        const message = byId("success-message");
        message.style.display = "block";
        setTimeout(() => {
            message.style.display = "none";
        }, 2000);
    }

    // 绑定游戏列表点击事件
    function setupGameClickEvents() {
        const gameItems = root.querySelectorAll(".game-item");
        gameItems.forEach(item => {
            item.addEventListener("click", () => {
                // 移除其他游戏项的选中样式
                gameItems.forEach(el => el.classList.remove("selected"));
                item.classList.add("selected"); // 为当前游戏项添加选中样式
                const gameId = item.getAttribute("data-game-id");
                selectGame(gameId); // 调用选择游戏的逻辑
            });
        });
    }


    // 游戏选中效果
    function selectGame(gameId) {
        root.querySelectorAll('.game-item').forEach(item => item.classList.remove('selected'));
        const selectedItem = root.querySelector(`.game-item[data-game-id="${gameId}"]`);
        if (selectedItem) selectedItem.classList.add('selected');
        showGameDetails(gameId);
    }


    // 显示游戏详细信息

    let detailRequest = 0;
    function showGameDetails(gameId) {
        const request = ++detailRequest;
        const detailsContainer = root.querySelector(".game-details");
        if (!detailsContainer) {
            console.error("Details container not found");
            return;
        }

        detailsContainer.setAttribute('aria-busy', 'true');
        detailMenuController?.abort();

        window.electronAPI.getGameDetails(gameId)
                .then(game => {
                    if (signal.aborted || request !== detailRequest || !game) return;
                    NekoCharts.disposeWithin(detailsContainer);
                    detailsContainer.innerHTML = `
                        <div class="tab-content">
                            <div class="game-detail-header">
                                <h2 id="game-name">${game.name}</h2>
                                <div class="ellipsis-menu">
                                    <button type="button" class="menu-button dropdown-trigger" aria-label="所选游戏操作" aria-haspopup="menu">⋮</button>
                                    <div class="library-menu" role="menu" aria-label="所选游戏操作">
                                        <button type="button" class="dropdown-choice" id="edit-game" role="menuitem">编辑游戏</button>
                                        <button type="button" class="dropdown-choice" id="delete-game" role="menuitem">删除游戏</button>
                                    </div>
                                </div>
                            </div>

                            <p id="total-time">总时长 ${(game.total_time / 3600).toFixed(1)} h · 排名 ${game.rank || '—'} · 最后运行 ${game.last_played || '—'}</p>
                            <div class="library-activity">
                                <section class="library-overview">
                                    <div class="library-section-header">
                                        <h3>游玩统计</h3>
                                        <label for="library-activity-range">时间范围</label>
                                        <select id="library-activity-range">
                                            <option value="7">近 7 天</option>
                                            <option value="30">近 30 天</option>
                                            <option value="90">近 90 天</option>
                                            <option value="180" selected>近 180 天</option>
                                            <option value="custom">自定义</option>
                                        </select>
                                    </div>
                                    <div class="library-custom-period" hidden>
                                        <label>开始 <input type="date" id="library-range-start"></label>
                                        <label>结束 <input type="date" id="library-range-end"></label>
                                        <button type="button" id="library-range-apply" class="refresh-button">应用</button>
                                    </div>
                                    <div class="library-activity-status" role="status"></div>
                                    <div class="library-stats"></div>
                                </section>
                                <div class="library-visuals">
                                    <section class="chart-container attendance-card">
                                        <div class="chart-header"><h3>出勤表</h3></div>
                                        <div id="daily-time-chart" class="attendance"></div>
                                    </section>
                                    <section class="game-trend">
                                        <div class="chart-header"><h3>区间游玩趋势</h3></div>
                                        <div id="game-trend-chart" class="chart-surface"></div>
                                    </section>
                                </div>
                                <section class="library-sessions">
                                    <div class="library-section-header">
                                        <h3>游玩记录</h3>
                                        <label for="library-session-date">按日期筛选</label>
                                        <input type="date" id="library-session-date">
                                        <button type="button" id="library-date-reset" class="refresh-button">清除日期</button>
                                    </div>
                                    <p class="library-session-status" aria-live="polite"></p>
                                    <div class="library-session-rows"></div>
                                    <button type="button" class="refresh-button" id="library-sessions-more" hidden>查看更多</button>
                                </section>
                            </div>
                        </div>
                    `;

                    // 渲染游戏记录和趋势图
                    detailMenuController?.abort();
                    detailMenuController = new AbortController();
                    const detailSignal = AbortSignal.any([signal, detailMenuController.signal]);
                    const menu = mountDropdown(detailsContainer.querySelector('.menu-button'),
                        detailsContainer.querySelector('.library-menu'), detailSignal);
                    byId('edit-game').addEventListener('click', () => {
                        menu.close(true);
                        closeAddGameModal();
                        editGame();
                    });
                    byId('delete-game').addEventListener('click', () => {
                        menu.close(true);
                        deleteGame();
                    });
                    mountLibraryActivity(detailsContainer.querySelector('.library-activity'), { ...game, id: Number(gameId) }, detailSignal, async () => {
                        const updated = await window.electronAPI.getGameDetails(gameId);
                        if (!detailSignal.aborted && updated) {
                            byId('total-time').textContent = `总时长 ${(updated.total_time / 3600).toFixed(1)} h · 排名 ${updated.rank || '—'} · 最后运行 ${updated.last_played || '—'}`;
                        }
                    });

                    detailsContainer.classList.add('show');
                    fadePageIn(detailsContainer.querySelector('.tab-content'));
                })
                .catch(error => {
                    console.error("Error loading game details:", error);
                }).finally(() => {
                    if (request === detailRequest) detailsContainer.removeAttribute('aria-busy');
                });
    }

    function closeAddGameModal() {
        closeModal(byId("add-game-modal"));
    }

    function closeEditGameModal() {
        closeModal(byId("edit-game-modal"));
    }



    // 提交添加游戏表单
    byId("add-game-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const gameData = {
            name: byId("game-name-input").value,
            icon: byId("game-icon").dataset.filePath || './assets/icon.png',
            poster_vertical: byId("game-poster-vertical").dataset.filePath || './assets/poster_vertical.webp',
            poster_horizontal: byId("game-poster-horizontal").dataset.filePath || './assets/poster_horizontal.webp',
            path: byId("game-path").value,
        };
        try {
            await window.electronAPI.addGame(gameData);
            byId("add-game-modal").style.display = "none";
            animationMessage(true, "成功录入游戏");
            loadGames();
        } catch (err) {
            console.error("Error adding game:", err);
            animationMessage(false, "无法录入游戏，请重试");
        }
    });

    function deleteGame() {
        const confirmation = confirm("确认删除此游戏及其所有数据吗？");
        if (!confirmation) return;

        const gameId = root.querySelector(".game-item.selected").dataset.gameId;

        window.electronAPI.deleteGame(gameId)
            .then(() => {
                animationMessage(false, "游戏已删除")
                loadGames(); // 重新加载游戏列表
                showNoGamesMessage(); // 清空游戏详情
            })
            .catch(error => {
                console.error("Error deleting game:", error);
                animationMessage(false, "删除游戏时发生错误，请重试")
            });
    }



    // 绑定编辑游戏事件
    function editGame() {
        const gameId = root.querySelector(".game-item.selected")?.dataset.gameId;
        if (!gameId) return alert("请选择一个游戏进行编辑");

        window.electronAPI.getGameDetails(gameId).then(game => {
            // 填充编辑表单数据
            byId("edit-game-name-input").value = game.name;
            byId("edit-game-icon").dataset.filePath = game.icon;
            byId("edit-icon-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(game.icon)})`;
            byId("edit-game-poster-vertical").dataset.filePath = game.poster_vertical;
            byId("edit-poster-vertical-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(game.poster_vertical)})`;
            byId("edit-game-poster-horizontal").dataset.filePath = game.poster_horizontal;
            byId("edit-poster-horizontal-preview").style.backgroundImage = `url(${window.electronAPI.filePathToURL(game.poster_horizontal)})`;
            byId("edit-game-path").value = game.path;

            // 显示编辑模态窗口
            openModal(byId("edit-game-modal"));
        }).catch(error => {
            console.error("Error fetching game details:", error);
        });
    }

    // 编辑表单提交
    byId("edit-game-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const gameId = root.querySelector(".game-item.selected")?.dataset.gameId;
        const gameData = {
            id: gameId,
            name: byId("edit-game-name-input").value,
            icon: byId("edit-game-icon").dataset.filePath || './assets/icon.png',
            poster_vertical: byId("edit-game-poster-vertical").dataset.filePath || './assets/poster_vertical.webp',
            poster_horizontal: byId("edit-game-poster-horizontal").dataset.filePath || './assets/poster_horizontal.webp',
            path: byId("edit-game-path").value,
        };

        try {
            await window.electronAPI.updateGame(gameData);
            animationMessage(true, "游戏已更新");
            byId("edit-game-modal").style.display = "none";
            loadGames();
        } catch (err) {
            console.error("Error updating game:", err);
            animationMessage(false, "更新游戏时发生错误，请重试")
        }
    });

    libraryInit();
};
