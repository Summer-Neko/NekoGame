window.settingsInit = function (root, signal) {
    const byId = id => root.querySelector("#" + id);
    AppUpdate.mount(root, signal);
    AppAppearance.mount(root, signal);
    // 确保在绑定事件之前检查元素是否存在
    const minimizeToTray = byId("minimizeToTray");
    const silentMode = byId("silentMode");
    const autoLaunch = byId("autoLaunch");
    const checkErrorsButton = byId("checkErrors");
    const openDataPathButton = byId("openDataPath");
    //硬件加速
    const hardwareAcceleration = byId("hardwareAcceleration");

    const getStarRailUrlButton = byId("getStarRailUrl");
    const getGenshinWishLinkButton = byId('getGenshinWishLink');


     // 处理背景图片选择
    const backgroundImageInput = byId("background-path");
    const backgroundOpacityInput = byId("backgroundOpacityInput");

    // 数据路径设置
    const dataFilePathInput = byId('dataFile-path');
    const browseButton = byId('browse-dataFile');
    const resetButton = byId('reset-dataFile');

    // 加载背景信息
    function loadBackgroundSettings() {
        window.electronAPI.invoke('loadBackgroundSettings').then(settings => {
            if (signal.aborted) return;
            // 检查背景图片路径是否存在
            if (settings.backgroundImage === null) {
                byId('background-path').value = '没有设置背景图片';
            }else{
                // 如果有背景图片
                byId('background-path').value = settings.backgroundImage || '';
            }
            // 检查透明度设置是否存在
            if (settings.backgroundOpacity) {
                // 默认透明度值为0.5
                byId('backgroundOpacityInput').value = settings.backgroundOpacity || '0.5';
            }
            document.body.style.background = `linear-gradient(rgba(33, 33, 33, ${backgroundOpacityInput.value}), rgba(33, 33, 33, ${backgroundOpacityInput.value})), url('${window.electronAPI.filePathToURL(backgroundImageInput.value)}')`;
            document.body.style.backgroundSize = "cover";
            document.body.style.backgroundRepeat = "no-repeat";
            document.body.style.backgroundPosition = "center";
        }).catch(error => {
            console.error('加载背景设置失败:', error);
        });
    }
    loadBackgroundSettings();


    // 监听背景图片选择
    if (backgroundImageInput) {
        byId('browse-background').addEventListener('click', async () => {
            // 通过IPC发送选择文件夹的请求
            const result = await window.electronAPI.selectBackgroundFile();
            if (result.canceled === false && result.filePaths.length > 0) {
                const filePath = result.filePaths[0];
                byId('background-path').value = filePath;
                // 可选择保存路径到数据库或直接应用
                await window.electronAPI.saveBackgroundSettings("backgroundImage", filePath);
                document.body.style.background = `linear-gradient(rgba(33, 33, 33, ${backgroundOpacityInput.value}), rgba(33, 33, 33, ${backgroundOpacityInput.value})), url('${window.electronAPI.filePathToURL(backgroundImageInput.value)}')`;
                document.body.style.backgroundSize = "cover";
                document.body.style.backgroundRepeat = "no-repeat";
                document.body.style.backgroundPosition = "center";
            }
        });
    }

    // 监听背景透明度变化
    if (backgroundOpacityInput) {
        backgroundOpacityInput.addEventListener("change", async (event) => {
            const opacity = event.target.value;
            await window.electronAPI.saveBackgroundSettings("backgroundOpacity", opacity);
        });
        backgroundOpacityInput.addEventListener("input", async (event) => {
            const opacity = event.target.value;
            // 更新背景样式
            document.body.style.background = `linear-gradient(rgba(33, 33, 33, ${opacity}), rgba(33, 33, 33, ${opacity})), url('${window.electronAPI.filePathToURL(backgroundImageInput.value)}')`;
            document.body.style.backgroundSize = "cover";
            document.body.style.backgroundRepeat = "no-repeat";
            document.body.style.backgroundPosition = "center";
        });
    }


    if (getStarRailUrlButton) {
        getStarRailUrlButton.addEventListener("click", async () => {
            const result = await window.electronAPI.invoke('getStarRailUrl');
            console.log(result);
            animationMessage(result.success, result.message);
        });
    }

    // 创建数据同步设置窗口
    byId('openDataSyncWindow').addEventListener('click', () => {
        window.electronAPI.send('openDataSyncWindow');
    });

    // 监听恢复默认配置按钮的点击事件
    byId('restore-defaults').addEventListener('click', () => {
        window.electronAPI.invoke('restoreDefaultBackgroundSettings')
            .then(() => {
                animationMessage(true, '背景设置已恢复为默认配置');
                // 更新配置
                loadBackgroundSettings();
            })
            .catch((err) => {
                console.error('恢复默认设置失败:', err);
                animationMessage(false, '恢复默认设置失败');
            });
    });
    byId('exportWuWa').addEventListener('click', async () => {
        const result = await window.electronAPI.invoke('exportGachaData');
        animationMessage(result.success, result.message);
    });

    byId('openCommonItems').addEventListener('click', async () => {
        try {
            await window.electronAPI.invoke('open-common-items');
        } catch (error) {
            console.error('打开 commonItems.json 出错:', error);
        }
    });


    if (getGenshinWishLinkButton) {
        getGenshinWishLinkButton.addEventListener('click', async () => {
            const result = await window.electronAPI.invoke('getGenshinWishLink');
            if(result.success){
                animationMessage(result.success, `原神祈愿链接获取成功, 已复制到剪贴板\n${result.message}`);
            }else{
                animationMessage(result.success, `原神祈愿链接获取失败\n${result.message}`);
            }
        });
    }

    if (minimizeToTray && silentMode && autoLaunch && hardwareAcceleration) {
        window.electronAPI.invoke("load-settings").then(settings => {
            minimizeToTray.checked = settings.minimizeToTray === "true";
            silentMode.checked = settings.silentMode === "true";
            autoLaunch.checked = settings.autoLaunch === "true";
            hardwareAcceleration.checked = settings.hardwareAcceleration === "true"; // 加入硬件加速的状态加载
        });
    }

    // 监听设置变化并保存
    [minimizeToTray, silentMode, autoLaunch, hardwareAcceleration].forEach(setting => {
        if (setting) {
            setting.addEventListener("click", () => {
                // 调用 save-setting IPC 方法保存设置
                window.electronAPI.invoke("save-setting", setting.id, setting.checked.toString()).then(() => {
                    if (setting.id === "autoLaunch") {
                        window.electronAPI.setAutoLaunch(setting.checked);
                    }
                    if (setting.id === "hardwareAcceleration") {
                        animationMessage(true, "硬件加速设置已更改，需要重启应用生效。");
                    }
                }).catch(err => {
                    animationMessage(false, `保存设置错误 ${setting.id}:`);
                    console.error(`保存设置错误 ${setting.id}:`, err);
                });
            });
        }
    });


    // 检查错误数据并显示反馈
    if (checkErrorsButton) {
        checkErrorsButton.addEventListener("click", () => {
            checkErrorsButton.disabled = true;
            checkErrorsButton.setAttribute('aria-busy', 'true');
            window.electronAPI.checkErrors().then(result => {
                if (result) {
                    animationMessage(true, `${result}`);
                } else {
                    animationMessage(true, "所有数据正常");
                }

            }).catch(err => {
                animationMessage(false,`检查错误时发生问题${err}`);
            }).finally(() => {
                checkErrorsButton.disabled = false;
                checkErrorsButton.removeAttribute('aria-busy');
            });
        });
    }

    // 打开数据文件夹
    if (openDataPathButton) {
        openDataPathButton.addEventListener("click", () => {
            window.electronAPI.openDataPath();
        });
    }
    // 检查外部链接
    root.querySelectorAll('a[target="_blank"]').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const url = e.currentTarget.href;
            window.electronAPI.openExternal(url);
        });
    });

    // 加载当前路径
    async function loadDataPath() {
        const result = await window.electronAPI.invoke('get-dataFile-path');
        if (result.path) {
            dataFilePathInput.value = result.path;
        }
    }

    // 选择自定义数据路径
    browseButton.addEventListener('click', async () => {
        browseButton.disabled = true;
        browseButton.setAttribute('aria-busy', 'true');
        browseButton.innerText = '请等待...';
        try {
            const result = await window.electronAPI.invoke('browse-dataFile');
            if (result.canceled) return;
            if (result.success) {
                animationMessage(true, `路径相同: ${result.path}`);
                dataFilePathInput.value = result.path;
            } else {
                animationMessage(false, result.message);
            }
        } catch (error) {
            console.error('切换路径时发生错误:', error);
            animationMessage(false, `路径更新失败\n${error}`);
        }finally {
            browseButton.disabled = false;
            browseButton.removeAttribute('aria-busy');
            browseButton.innerText = '更新数据路径';
        }
    });

    // 恢复默认数据路径
    resetButton.addEventListener('click', async () => {
        resetButton.disabled = true;
        resetButton.setAttribute('aria-busy', 'true');
        resetButton.innerText = '请等待...';
        try {
            const result = await window.electronAPI.invoke('reset-dataFile');
            if (result.canceled) return;
            if (result.success) {
                animationMessage(true, '目前已是默认路径');
                dataFilePathInput.value = result.path;
            } else {
                animationMessage(false, result.message);
            }
        } catch (error) {
            console.error('恢复路径时发生错误:', error);
            animationMessage(false, `重置路径失败\n${error}`);
        }finally {
            resetButton.disabled = false;
            resetButton.removeAttribute('aria-busy');
            resetButton.innerText = '恢复默认路径';
        }
    });

    const customPathInput = byId("custom-path");
    const savePathButton = byId("save-path");
    const resetPathButton = byId("reset-path");

    // 初始化加载自定义路径
    const loadCustomPath = async () => {
        const customPath = await window.electronAPI.invoke("get-custom-path");
        customPathInput.value = customPath || ""; // 如果没有配置，则显示为空
    };

    // 保存自定义路径
    savePathButton.addEventListener("click", async () => {
        const customPath = customPathInput.value.trim();

        if (!customPath) {
            animationMessage(false, "自定义路径不能为空！");
            return;
        }

        await window.electronAPI.invoke("set-custom-path", customPath);
        animationMessage(true, "自定义路径已保存！");
    });

    // 恢复默认路径
    resetPathButton.addEventListener("click", async () => {
        await window.electronAPI.invoke("reset-custom-path");
        animationMessage(true, "已恢复默认源！");
        loadCustomPath();
    });

    // 初始化
    loadCustomPath();
    // 初始化加载路径
    loadDataPath();

};
