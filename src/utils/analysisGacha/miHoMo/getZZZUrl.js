const { ipcMain, clipboard, shell } = require('electron');
const os = require('node:os');
const path = require('node:path');
const { db } = require('../../../app/database');
const { selectZzzRequest } = require('./zzzRequests');
const { findGameDirectory, findCacheDirectory, findGachaUrls, readPlayerLogGachaUrl } = require('./zzzCache');

const localLow = path.join(os.homedir(), 'AppData', 'LocalLow');

async function getCacheDirectory() {
    const registeredPaths = await new Promise((resolve, reject) => {
        db.all("SELECT path FROM games WHERE lower(path) LIKE '%zenlesszonezero.exe'", (error, rows) => {
            if (error) reject(error);
            else resolve(rows.map(row => row.path));
        });
    });
    const gameDirectory = await findGameDirectory(registeredPaths, localLow);
    return findCacheDirectory(gameDirectory);
}

async function getZZZUrl() {
    try {
        const [log, cache] = await Promise.allSettled([
            readPlayerLogGachaUrl(localLow),
            getCacheDirectory().then(findGachaUrls)
        ]);
        if (!log.value && cache.status === 'rejected') throw cache.reason;
        const result = await selectZzzRequest(log.value, cache.value || []);
        return { success: true, ...result };
    } catch (error) {
        return { success: false, message: error.message };
    }
}

ipcMain.handle('getZZZLink', async () => {
    const result = await getZZZUrl();
    if (!result.success) return result;
    clipboard.writeText(result.url);
    return { success: true, message: '调频记录链接已复制到剪贴板。' };
});

ipcMain.handle('clear-zzz-url-cache', async () => {
    try {
        const directory = await getCacheDirectory();
        const error = await shell.openPath(directory);
        if (error) throw new Error(error);
        return { success: true, message: '已打开调频缓存目录。' };
    } catch (error) {
        return { success: false, message: `打开缓存目录失败：${error.message}` };
    }
});

module.exports = { getZZZUrl };
