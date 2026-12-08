const path = require('node:path');
const { autoUpdater } = require('electron-updater');
const { ipcMain, BrowserWindow, shell, app } = require('electron');

function initializeUpdater({ getWindow, getTray }) {
    let guideWindow;
    let store;
    let skippedVersion;
    const preferences = import('electron-store').then(({ default: Store }) => {
        store = new Store();
        skippedVersion = store.get('skippedUpdateVersion');
    }).catch(error => console.error('读取更新设置失败:', error.message));

    const version = app.getVersion();
    let state = { phase: app.isPackaged ? 'idle' : 'development', version };
    let pending;
    let offered;

    function publish(phase, details = {}) {
        state = { phase, version, ...details };
        const window = getWindow();
        if (window && !window.isDestroyed()) window.webContents.send('app-update-state', state);
        getTray()?.setToolTip(phase === 'downloading' ? `NekoGame · 正在下载 ${state.percent}%` : 'NekoGame');
    }

    function fail(error) {
        console.error('应用更新失败:', error.message);
        publish('error');
    }

    function run(operation) {
        if (pending) return pending;
        pending = Promise.resolve().then(operation).catch(fail).finally(() => { pending = null; });
        return pending;
    }

    function check(manual) {
        if (!app.isPackaged || pending || ['downloading', 'ready', 'installing'].includes(state.phase)) return;
        offered = null;
        publish('checking');
        return run(async () => {
            const result = await autoUpdater.checkForUpdates();
            if (state.phase === 'checking') publish(result ? 'current' : 'error');
            if (manual && state.phase === 'skipped' && offered) publish('available', { target: offered.version });
        });
    }

    function openGuide() {
        if (guideWindow && !guideWindow.isDestroyed()) {
            guideWindow.focus();
            return;
        }
        const parent = getWindow();
        guideWindow = new BrowserWindow({
            width: 570,
            height: 600,
            resizable: false,
            modal: Boolean(parent),
            parent: parent || undefined,
            backgroundColor: '#1e1e1e',
            frame: false,
            webPreferences: { preload: path.join(__dirname, '../appearancePreload.js') }
        });
        guideWindow.on('closed', () => { guideWindow = null; });
        const openExternal = url => {
            if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(console.error);
        };
        guideWindow.webContents.setWindowOpenHandler(({ url }) => {
            openExternal(url);
            return { action: 'deny' };
        });
        guideWindow.webContents.on('will-navigate', (event, url) => {
            event.preventDefault();
            openExternal(url);
        });
        guideWindow.loadFile(path.join(__dirname, '../pages/modalPages/guide.html')).catch(console.error);
    }

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on('error', error => {
        if (!pending || state.phase === 'installing') fail(error);
    });
    autoUpdater.on('update-available', info => {
        offered = info;
        publish(info.version === skippedVersion ? 'skipped' : 'available', { target: info.version });
    });
    autoUpdater.on('update-not-available', () => publish('current'));
    autoUpdater.on('download-progress', progress => {
        publish('downloading', {
            target: offered?.version,
            percent: Math.round(Math.min(100, Math.max(0, progress.percent || 0))),
            bytesPerSecond: progress.bytesPerSecond || 0
        });
    });
    autoUpdater.on('update-downloaded', info => publish('ready', { target: info.version }));

    ipcMain.handle('app-update-state', () => state);
    ipcMain.handle('app-update-action', async (_event, action) => {
        await preferences;
        if (action === 'check') {
            await check(true);
        } else if (!pending && state.phase === 'available' && offered) {
            if (action === 'skip') {
                skippedVersion = offered.version;
                try {
                    store?.set('skippedUpdateVersion', skippedVersion);
                } catch (error) {
                    console.error('保存版本跳过设置失败:', error.message);
                }
                publish('skipped', { target: skippedVersion });
            } else if (action === 'download') {
                publish('downloading', { target: offered.version, percent: 0, bytesPerSecond: 0 });
                await run(() => autoUpdater.downloadUpdate());
            }
        } else if (action === 'install' && state.phase === 'ready') {
            await pending;
            if (state.phase === 'ready') {
                publish('installing', { target: state.target });
                await run(() => autoUpdater.quitAndInstall(false, true));
            }
        }
        return state;
    });
    ipcMain.on('open-update-log', openGuide);

    return async function start() {
        await preferences;
        if (app.isPackaged && getWindow() && store?.get('appVersion') !== version) {
            openGuide();
            try {
                store?.set('appVersion', version);
            } catch (error) {
                console.error('保存应用版本失败:', error.message);
            }
        }
        check(false);
    };
}

module.exports = { initializeUpdater };
