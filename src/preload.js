const { contextBridge, ipcRenderer } = require('electron');
let appPath = ''; // 初始化应用路径
let dbPath = ''; // 初始化 dbPath
ipcRenderer.on('set-db-path', (_, path) => {
    dbPath = path;
});


ipcRenderer.on('set-app-path', (_, path) => {
    appPath = path;
});

function filePathToURL(filePath) {
    if (!filePath) return '';
    if (filePath.startsWith('./assets')) {
        filePath = `${appPath}/${filePath.replace('./', '')}`;
    }
    return `file://${filePath.replace(/\\/g, '/').replace(/ /g, '%20')}`;
}



contextBridge.exposeInMainWorld('electronAPI', {
    loadGames: () => ipcRenderer.invoke("load-games"),
    addGame: (gameData) => ipcRenderer.invoke("add-game", gameData),
    openFile: () => ipcRenderer.invoke("open-file"),
    selectImageFile: () => ipcRenderer.invoke("select-image"),
    getGameTrendData: (gameId) => ipcRenderer.invoke('get-game-trend-data', gameId),
    getGameDetails: (gameId) => ipcRenderer.invoke('get-game-details', gameId),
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
    on: (channel, listener) => {ipcRenderer.on(channel, listener);},
    send: (channel, data) => {ipcRenderer.send(channel, data);},
    onAppearanceUpdated: callback => { ipcRenderer.on('appearance-updated', (_event, appearance) => callback(appearance)); },
    onAppNotification: callback => ipcRenderer.on('app-notification', (_event, data) => callback(data)),
    onAppUpdateState: callback => ipcRenderer.on('app-update-state', (_event, state) => callback(state)),
    getGameDailyTimeData: (gameId) => ipcRenderer.invoke('get-game-daily-time-data', gameId),
    openDataPath: (path) => ipcRenderer.send('open-data-path', path),
    openExternal: (url) => ipcRenderer.send('open-external', url),
    launchGame: (gamePath) => ipcRenderer.invoke('launch-game', gamePath),
    invoke: (channel, ...args) => ipcRenderer.invoke(channel, ...args), // 通用的 invoke 方法
    refreshGachaRecords: () => ipcRenderer.invoke('refresh-gacha-records'),
    // 获取已保存的记录
    getGachaRecords: () => ipcRenderer.invoke('get-gacha-records'),
    getLastQueryUid: () => ipcRenderer.invoke('get-last-query-uid'),
    getPlayerUIDs: () => ipcRenderer.invoke('get-player-uids'),
    saveBackgroundSettings: (key, value) => {ipcRenderer.invoke('saveBackgroundSettings', key, value); }, // 发送保存设置到主进程
    selectBackgroundFile: () => ipcRenderer.invoke('selectBackgroundFile'),  // 调用主进程的 `selectBackgroundFile`
});
