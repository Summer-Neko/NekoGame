require('./settings/hardwareAcceleration');

require('./pagesIpc/gameManager');
require('./pagesIpc/libraryIPC');
require('./pagesIpc/homeIPC');
require('./pagesIpc/launchGame');
require('./gameDetectIpc');

require('./settings/openCommonItems');
require('./gameTools/getPlanningData');

require('./settings/appearance');

const { createArtCache } = require('./gameTools/artCache');
const resolveArt = createArtCache(require('node:path').join(process.env.NEKO_GAME_FOLDER_PATH, 'cache', 'gacha-art'));
resolveArt.ensureLayout().catch(error => console.warn('迁移旧美术缓存失败:', error.message));
require('electron').ipcMain.handle('gacha-art', (_, game, name, kind) => resolveArt(game, name, kind).catch(() => null));

const { ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
let prefs;
ipcMain.handle('open-ui-preferences', (_, legacy) => {
    prefs ??= require('./settings/uiPreferences').createPreferences(require('./database').db);
    return prefs.open(legacy);
});
ipcMain.on('save-ui-preference', (_, entry) => {
    try { prefs?.set(entry.key, entry.value); } catch (error) { console.error('保存界面设置失败', error.message); }
});
ipcMain.handle('art-estimate', (_, game) => resolveArt.estimate(game));
ipcMain.handle('art-update', ({ sender }, game) => resolveArt.update(game, state => {
    if (!sender.isDestroyed()) sender.send('art-progress', state);
}));
ipcMain.handle('art-directory', (_, game) => {
    try {
        return resolveArt.directory(game);
    } catch {
        return null;
    }
});
ipcMain.handle('art-open-folder', async (_, game) => {
    try {
        const directory = resolveArt.directory(game);
        await resolveArt.ensureLayout();
        await fs.mkdir(directory, { recursive: true });
        const error = await shell.openPath(directory);
        return error ? { success: false, message: error } : { success: true };
    } catch (error) {
        console.error('打开美术资源文件夹失败:', error.message);
        return { success: false, message: '无法打开美术资源文件夹。' };
    }
});
require('./gameTools/sharePng');
