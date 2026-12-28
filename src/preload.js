const { contextBridge, ipcRenderer } = require('electron');
const pathToFileURL = require('node:url').pathToFileURL;
const pathModule = require('node:path');

function filePathToURL(filePath) {
    if (!filePath) return '';
    if (/^\.\/cache\/(?:detected-game-(?:icons|art)\/[\w-]+\.(?:jpg|png)|game-art\/[a-z0-9_-]+\.(?:png|webp))$/.test(filePath)) {
        return pathToFileURL(pathModule.resolve(process.env.NEKO_GAME_FOLDER_PATH, filePath)).href.replaceAll("'", '%27');
    }
    // Resolve old database entries against the renderer's assets in both dev and app.asar.
    if (filePath.startsWith('./assets/')) return new URL(filePath, window.location.href).href;
    const path = filePath.replaceAll('\\', '/');
    const url = new URL('file:' + (path.startsWith('//') ? '' : '///') +
        path.replaceAll('%', '%25').replaceAll('#', '%23').replaceAll('?', '%3F'));
    return url.href.replaceAll("'", '%27');
}

contextBridge.exposeInMainWorld('electronAPI', {
    loadGames: () => ipcRenderer.invoke("load-games"),
    addGame: (gameData) => ipcRenderer.invoke("add-game", gameData),
    openFile: () => ipcRenderer.invoke("open-file"),
    selectImageFile: () => ipcRenderer.invoke("select-image"),
    getGameTrendData: (gameId) => ipcRenderer.invoke('get-game-trend-data', gameId),
    getGameDetails: (gameId) => ipcRenderer.invoke('get-game-details', gameId),
    setGameBackgroundMute: (gameId, enabled) => ipcRenderer.invoke('set-game-background-mute', gameId, enabled),
    minimizeWindow: () => ipcRenderer.send('window-minimize'),
    maximizeWindow: () => ipcRenderer.send('window-maximize'),
    closeWindow: () => ipcRenderer.send('window-close'),
    getGameTimeData: () => ipcRenderer.invoke('get-game-time-data'),
    onRunningStatusUpdated: callback => {
        const listener = (_event, data) => callback(data);
        ipcRenderer.on('running-status-updated', listener);
        return () => ipcRenderer.removeListener('running-status-updated', listener);
    },
    onGameDataUpdated: callback => {
        const listener = () => callback();
        ipcRenderer.on('game-data-updated', listener);
        return () => ipcRenderer.removeListener('game-data-updated', listener);
    },
    getAnalysisData: (type, range) => ipcRenderer.invoke('fetch-analysis-data', { type, range }),
    refreshAnalysisData: (type) => ipcRenderer.invoke('refresh-analysis-data', type),
    getLeaderboardData: () => ipcRenderer.invoke('getLeaderboardData'),
    getLogData: (page) => ipcRenderer.invoke('get-log-data', page),
    deleteGame: (gameId) => ipcRenderer.invoke("delete-game", gameId),
    updateGame: (gameData) => ipcRenderer.invoke("update-game", gameData),
    filePathToURL,

    setAutoLaunch: (enabled) => ipcRenderer.invoke("set-auto-launch", enabled),
    checkErrors: () => ipcRenderer.invoke("check-errors"),
    on: (channel, listener) => {
        ipcRenderer.on(channel, listener);
        return () => ipcRenderer.removeListener(channel, listener);
    },
    send: (channel, data) => {ipcRenderer.send(channel, data);},
    onAppearanceUpdated: callback => { ipcRenderer.on('appearance-updated', (_event, appearance) => callback(appearance)); },
    onAppNotification: callback => ipcRenderer.on('app-notification', (_event, data) => callback(data)),
    onAppUpdateState: callback => ipcRenderer.on('app-update-state', (_event, state) => callback(state)),
    getGameDailyTimeData: (gameId) => ipcRenderer.invoke('get-game-daily-time-data', gameId),
    openDataPath: (path) => ipcRenderer.send('open-data-path', path),
    openExternal: (url) => ipcRenderer.send('open-external', url),
    launchGame: gameId => ipcRenderer.invoke('launch-game', gameId),
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args), // 通用的 invoke 方法
    refreshGachaRecords: () => ipcRenderer.invoke('refresh-gacha-records'),
    // 获取已保存的记录
    getGachaRecords: uid => ipcRenderer.invoke('get-gacha-records', uid),
    getLastQueryUid: () => ipcRenderer.invoke('get-last-query-uid'),
    getPlayerUIDs: () => ipcRenderer.invoke('get-player-uids'),
    saveBackgroundSettings: (key, value) => {ipcRenderer.invoke('saveBackgroundSettings', key, value); }, // 发送保存设置到主进程
    selectBackgroundFile: () => ipcRenderer.invoke('selectBackgroundFile'),  // 调用主进程的 `selectBackgroundFile`
});
