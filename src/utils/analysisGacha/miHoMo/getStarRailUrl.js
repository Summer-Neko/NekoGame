const { ipcMain, clipboard, shell} = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { clientLogs, extractWishUrl } = require('./regions');

const GameLogPath = {
    CN: path.join('miHoYo', '崩坏：星穹铁道'),
    GLOBAL: path.join('Cognosphere', 'Star Rail')
};

function getGameLogPaths(selected) {
    const basePath = path.join(os.homedir(), 'AppData', 'LocalLow');
    return clientLogs(path.join(basePath, GameLogPath.CN, 'Player.log'),
        path.join(basePath, GameLogPath.GLOBAL, 'Player.log'), selected);
}

function getGameInstallPath(logPath) {
    const logFiles = [logPath, logPath.replace('Player.log', 'Player-prev.log')];
    for (const file of logFiles) {
        if (fs.existsSync(file)) {
            const content = fs.readFileSync(file, 'utf-8');
            const match = content.match(/Loading player data from (.+?)data\.unity3d/);
            if (match) {
                return match[1].trim();
            }
        }
    }
    return null;
}

function getLatestCachePath(gamePath) {
    const cacheBasePath = path.join(gamePath, 'webCaches');
    if (!fs.existsSync(cacheBasePath)) return null;
    const folders = fs.readdirSync(cacheBasePath).filter((folder) =>
        /^\d+\.\d+\.\d+\.\d+$/.test(folder)
    );
    let latestCachePath = null;
    let maxVersion = 0;
    folders.forEach((folder) => {
        const version = parseInt(folder.split('.').join(''), 10);
        if (version > maxVersion) {
            maxVersion = version;
            latestCachePath = path.join(cacheBasePath, folder, 'Cache', 'Cache_Data', 'data_2');
        }
    });
    return latestCachePath;
}

ipcMain.handle('getStarRailUrl', () => {
    const { success, message } = getStarRailLink();
    return { success, message };
});

function getStarRailLink(selected = 'auto') {
    for (const file of getGameLogPaths(selected)) {
        try {
            const gamePath = getGameInstallPath(file);
            if (!gamePath) continue;
            const cachePath = getLatestCachePath(gamePath);
            if (!cachePath) continue;
            const gachaUrl = extractWishUrl(fs.readFileSync(cachePath, 'latin1'), 'hkrpg', selected);
            if (!gachaUrl) continue;
            clipboard.writeText(gachaUrl);
            return { success: true, url: gachaUrl, message: '星铁抽卡链接已复制到剪贴板。' };
        } catch { /* 自动模式继续检查另一个客户端 */ }
    }
    return { success: false, message: '未找到匹配的跃迁链接，请在所选区服中打开跃迁记录后重试。' };
}

function getStarRailCacheFilePath(selected) {
  const [log] = getGameLogPaths(selected);
  const gamePath = log && getGameInstallPath(log);
  if (!gamePath) {
    return { success: false, message: '未找到崩铁日志文件，请确认游戏是否启动过。' };
  }

  const cacheFilePath = getLatestCachePath(gamePath);
  if (!cacheFilePath) {
    return { success: false, message: '未找到 webCaches 缓存目录，请确保游戏至少启动过一次。' };
  }

  return { success: true, gamePath, cacheFilePath };
}

/**
 * 打开缓存文件所在目录并高亮 data_2
 */
ipcMain.handle('clear-starRail-url-cache', async (_event, selected) => {
  try {
    const info = getStarRailCacheFilePath(selected);
    if (!info.success) return info;

    const { cacheFilePath } = info;

    if (fs.existsSync(cacheFilePath)) {
      shell.showItemInFolder(cacheFilePath);
      return {
        success: true,
        message: `已打开缓存文件位置：\n${cacheFilePath}`,
        path: cacheFilePath,
      };
    }

    // data_2 不存在：打开它所在目录
    const dir = path.dirname(cacheFilePath);
    if (fs.existsSync(dir)) {
      await shell.openPath(dir);
      return {
        success: false,
        message: `未找到缓存文件 data_2，但已打开目录：\n${dir}\n请确认游戏已启动并打开过抽卡历史页面。`,
        path: dir,
      };
    }

    return {
      success: false,
      message: `未找到缓存目录：\n${dir}\n请确认游戏已启动过。`,
    };
  } catch (error) {
    console.error('[clear-starRail-url-cache] error:', error);
    return { success: false, message: `操作失败: ${error.message}` };
  }
});

module.exports = { getStarRailLink };
