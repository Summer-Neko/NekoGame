const { app, BrowserWindow, Tray, Menu, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('node:fs');
for (const stream of [process.stdout, process.stderr]) {
    stream.on('error', error => {
        if (error.code !== 'EPIPE') throw error;
    });
}
const devMode = !app.isPackaged && process.env.NEKOGAME_DEV === '1';
const iconPath = path.join(__dirname, 'assets', 'icon.ico');
if (process.platform === 'win32') app.setAppUserModelId('com.wenpeng.nekogame');
if (devMode) {
    const profile = process.env.NEKOGAME_DEV_PROFILE || path.join(app.getPath('appData'), 'NekoGame-dev');
    fs.mkdirSync(profile, { recursive: true });
    app.setPath('userData', profile);
}
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
    return;
}
//在调用database前设置
const { finishTransfer } = require('./app/settings/dataFile');
require("./app/console");  // 导入日志管理
require('./utils/syncMessage'); //导入消息通知


const { initializeDatabase, getSetting, setSetting} = require('./app/database');
const { startGameTracking, sendRunningStatus } = require('./app/gameTracker');
const { syncBackgroundMute, updateBackgroundMuteRunning, stopBackgroundMute } = require('./app/backgroundMute');
const { initializeUpdater } = require('./app/update');
const {
    recoverSilverBiliCapture, hasActiveSilverBiliCapture, shutdownSilverBiliCapture
} = require('./utils/analysisGacha/silverBiliProxy');


let tray = null;
let mainWindow;
let resume;
global.mainWindow = mainWindow; // 将 mainWindow 保存在全局对象中
// let isWindowVisible = true;
let minimizeToTraySetting = false;
let quitting = false;
let silverBiliCleaning = false;
app.on('before-quit', (event) => {
    quitting = true;
    stopBackgroundMute();
    if (!hasActiveSilverBiliCapture()) return;
    event.preventDefault();
    if (silverBiliCleaning) return;
    silverBiliCleaning = true;
    shutdownSilverBiliCapture()
        .catch(error => console.error('清理白银之城临时网络设置失败:', error?.message || error))
        .finally(() => { silverBiliCleaning = false; app.quit(); });
});


function createTray() {
    tray = new Tray(iconPath);
    const contextMenu = Menu.buildFromTemplate([
        { label: '退出应用', click: () => app.quit() }
    ]);
    tray.setToolTip('Neko Game');
    tray.setContextMenu(contextMenu);

    tray.on('click', () => {
        if (!mainWindow) {
            createWindow();  // 如果主窗口未创建，则创建窗口
            sendRunningStatus(); // 立即发送最新的运行状态
        } else {
            if (mainWindow.isVisible()) {
                mainWindow.hide();
            } else {
                mainWindow.show();
                // 每次窗口显示时发送刷新事件
                sendRunningStatus(); // 立即发送最新的运行状态
                mainWindow.focus();
            }
        }
    });
    global.tray = tray;
}


function createWindow() {
    mainWindow = new BrowserWindow({
        icon: iconPath,
        width: 1250,
        height: 700,
        ...resume?.bounds,
        minWidth: 1000,
        minHeight: 600,
        backgroundColor: '#1e1e1e',
        webPreferences: {
            sandbox: false,
            preload: path.join(__dirname, 'preload.js'), // 指定 preload 脚本
            contextIsolation: true,
            enableRemoteModule: false,
            nodeIntegration: false
        },
        frame: false
    });
    mainWindow.loadFile(path.join(__dirname, 'index.html'), { query: resume?.route || {} });
    if (resume?.maximized) mainWindow.maximize();
    resume = null;
    require('./app/trayIdle').watchTrayIdle(mainWindow, ipcMain, state => { resume = state; });
    loadBackground(mainWindow);

    // 打开开发者工具
    // mainWindow.webContents.once('dom-ready', () => {
    //    mainWindow.webContents.openDevTools();
    // });
    // 定义后全局导出 mainWindow
    global.mainWindow = mainWindow; // 更新global.mainWindow
    // mainWindow.on('minimize', () => {
    //     isWindowVisible = false;
    // });
    // mainWindow.on('restore', () => {
    //     isWindowVisible = true;
    // });
    mainWindow.on('close', (event) => {
        if (minimizeToTraySetting && !quitting) {
            event.preventDefault();
            mainWindow.hide();
        } else if (!quitting) {
            event.preventDefault();
            setImmediate(() => app.quit());
        }
    });
    mainWindow.on('closed', () => {
        mainWindow = null;
        global.mainWindow = null;
    });
}


ipcMain.handle("load-settings", async () => {
    const settings = {};
    const keys = ["minimizeToTray", "silentMode", "autoLaunch", "hardwareAcceleration"];

    for (const key of keys) {
        settings[key] = await new Promise((resolve) => {
            getSetting(key, (err, value) => {
                if (err) {
                    console.error(`Error loading setting ${key}:`, err);
                    resolve("false"); // 默认值
                } else {
                    resolve(value || "false"); // 默认为 "false"
                }
            });
        });
    }
    return settings;
});

ipcMain.handle("save-setting", (event, key, value) => {
    setSetting(key, value, (err) => {
        if (err) {
            console.error(`Error saving setting ${key}:`, err);
        } else {
            if (key === "minimizeToTray") {
                minimizeToTraySetting = value === "true";
            }
        }
    });
});


// 窗口控制事件
ipcMain.on('window-minimize', () => mainWindow.minimize());
ipcMain.on('window-maximize', () => {
    if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
    } else {
        mainWindow.maximize();
    }
});
ipcMain.on('window-close', () => mainWindow.close());
async function initializeSettings() {
    minimizeToTraySetting = await new Promise((resolve) => {
        getSetting("minimizeToTray", (err, value) => {
            resolve(value === "true");
        });
    });

    const silentMode = await new Promise((resolve) => {
        getSetting("silentMode", (err, value) => {
            resolve(value === "true");
        });
    });

    // 如果 silentMode 为 true，不显示主窗口，只创建托盘图标
    if (silentMode) {
        createTray();
    } else {
        createWindow();
        createTray();
    }
}
require('./utils/analysisGacha/analysisIpc'); // 引入分析相关的 IPC 逻辑
// 设置页面
const { checkSessions } = require('./utils/settings/checkError');
require('./utils/settings/export/exportExcel');
const { loadBackground } = require('./utils/settings/background');
// 页面功能
require('./app/appIPC');
app.whenReady().then(async () => {
    await initializeDatabase();
    try {
        await recoverSilverBiliCapture();
    } catch (error) {
        console.error('恢复白银之城临时网络设置失败:', error?.message || error);
    }
    try {
        require('./app/settings/gameArtwork').migrateGameArtwork(require('./app/database').db,
            app.getPath('userData'), process.env.NEKO_GAME_FOLDER_PATH);
    } catch (error) { console.warn('旧游戏图片迁移失败，保留原路径', error.message); }
    finishTransfer();
    await checkSessions(true).catch(error => console.error('自动整理数据失败:', error));
    require('./app/uploadData/uploadDataIpc');
    const startUpdater = initializeUpdater({ getWindow: () => mainWindow, getTray: () => tray });
    await initializeSettings();
    startGameTracking();
    syncBackgroundMute();
    await startUpdater();
}).catch(error => console.error('应用启动失败:', error));

app.on('second-instance', () => {
    if (!app.isReady()) return;
    if (!mainWindow) createWindow();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
});

// 触发运行状态更新通知
ipcMain.on('running-status-updated', (event, runningStatus) => {
    updateBackgroundMuteRunning(runningStatus);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
        mainWindow.webContents.send('running-status-updated', runningStatus);
    }
});

ipcMain.on('request-running-status', (event) => {
    sendRunningStatus(); // 立即发送最新的运行状态
});

// 开机自启动
ipcMain.handle("set-auto-launch", (event, enabled) => {
    app.setLoginItemSettings({ openAtLogin: enabled });
});

ipcMain.on('open-external', (event, url) => {
    if (url) {
        shell.openExternal(url);
    }
});

app.on('window-all-closed', () => {
    // 在托盘模式下不退出应用
    if (process.platform !== 'darwin' && !tray) {
        app.quit();
    }
});

app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
