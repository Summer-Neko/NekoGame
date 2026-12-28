const { ipcMain, clipboard, shell } = require('electron');
const os = require('node:os');
const path = require('node:path');
const { db } = require('../../../app/database');
const { selectZzzRequest } = require('./zzzRequests');
const { findGameDirectory, findCacheDirectory, findGachaUrls, readPlayerLogGachaUrl } = require('./zzzCache');

const { matchesRegion } = require('./regions');
const localLow = path.join(os.homedir(), 'AppData', 'LocalLow');

async function getCacheDirectory(selected) {
    const registeredPaths = await new Promise((resolve, reject) => {
        db.all("SELECT path FROM games WHERE lower(path) LIKE '%zenlesszonezero.exe'", (error, rows) => {
            if (error) reject(error);
            else resolve(rows.map(row => row.path));
        });
    });
    const gameDirectory = await findGameDirectory(registeredPaths, localLow, selected);
    return findCacheDirectory(gameDirectory);
}

async function getZZZUrl(selected = 'auto') {
    try {
        const [log, cache] = await Promise.allSettled([
            readPlayerLogGachaUrl(localLow, selected),
            getCacheDirectory(selected).then(findGachaUrls)
        ]);
        if (!log.value && cache.status === 'rejected') throw cache.reason;
        const urls = (cache.value || []).filter(url => matchesRegion(url, 'nap', selected));
        if (!log.value && !urls.length) throw new Error('未找到匹配的链接，请在所选区服中打开调频记录后重试。');
        const result = await selectZzzRequest(log.value, urls);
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

ipcMain.handle('clear-zzz-url-cache', async (_event, selected) => {
    try {
        const directory = await getCacheDirectory(selected);
        const error = await shell.openPath(directory);
        if (error) throw new Error(error);
        return { success: true, message: '已打开调频缓存目录。' };
    } catch (error) {
        return { success: false, message: `打开缓存目录失败：${error.message}` };
    }
});

module.exports = { getZZZUrl };
