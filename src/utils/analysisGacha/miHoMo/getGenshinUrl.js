const { ipcMain, clipboard,shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { clientLogs, extractWishUrl } = require('./regions');

// 动态获取日志路径
function getLogPaths(selected) {
    const basePath = path.join(process.env.USERPROFILE, 'AppData', 'LocalLow', 'miHoYo');
    const globalPath = path.join(basePath, 'Genshin Impact', 'output_log.txt');
    const chinaPath = path.join(basePath, '原神', 'output_log.txt');

    return clientLogs(chinaPath, globalPath, selected);
}

// 从日志文件中解析游戏路径
function extractGameDir(logContent) {
    const match = logContent.match(/([A-Z]:[\\/].+?[\\/](GenshinImpact_Data|YuanShen_Data))/i);
    if (match) {
        return match[1];
    }
    return null;
}

// 动态获取最新缓存文件夹
function getLatestCacheVersion(gameDir) {
    const webCachesPath = path.join(gameDir, 'webCaches');
    if (!fs.existsSync(webCachesPath)) {
        throw new Error('未找到 webCaches 目录，请确认游戏是否启动过。');
    }

    const subdirs = fs
        .readdirSync(webCachesPath, { withFileTypes: true })
        .filter((dir) => dir.isDirectory())
        .map((dir) => ({
            name: dir.name,
            time: fs.statSync(path.join(webCachesPath, dir.name)).mtimeMs
        }))
        .sort((a, b) => b.time - a.time); // 按修改时间从新到旧排序

    if (subdirs.length === 0) {
        throw new Error('webCaches 目录中未找到任何版本文件夹。');
    }

    return subdirs[0].name; // 返回最新文件夹的名称
}

ipcMain.handle('getGenshinWishLink', () => {
    const { success, message } = getGenshinWishUrl();
    return { success, message };
});

function getGenshinCacheFilePath(logPath) {
    const gameDir = extractGameDir(fs.readFileSync(logPath, 'utf8'));
    if (!gameDir) throw new Error('无法解析游戏路径，请确保日志文件完整。');
    return path.join(gameDir, 'webCaches', getLatestCacheVersion(gameDir), 'Cache', 'Cache_Data', 'data_2');
}

function getGenshinWishUrl(selected = 'auto') {
    for (const file of getLogPaths(selected)) {
        try {
            const cache = fs.readFileSync(getGenshinCacheFilePath(file), 'latin1');
            const wishLink = extractWishUrl(cache, 'hk4e', selected);
            if (!wishLink) continue;
            clipboard.writeText(wishLink);
            return { success: true, url: wishLink, message: '祈愿记录链接已复制到剪贴板！' };
        } catch { /* 自动模式继续检查另一个客户端 */ }
    }
    return { success: false, message: '未找到匹配的祈愿链接，请在所选区服中打开祈愿记录后重试。' };
}

/**
 * 打开缓存文件所在目录并高亮 data_2
 */
ipcMain.handle('clear-genshin-url-cache', async (_event, selected) => {
  try {
    const [log] = getLogPaths(selected);
    if (!log) return { success: false, message: '未找到对应的原神日志文件。' };
    const cacheFilePath = getGenshinCacheFilePath(log);
    if (fs.existsSync(cacheFilePath)) {
      // 打开资源管理器并高亮该文件
      shell.showItemInFolder(cacheFilePath);
      return {
        success: true,
        message: `已打开缓存文件位置\n${cacheFilePath}`,
        path: cacheFilePath,
      };
    } else {
      // 文件不存在：至少打开目录（避免 showItemInFolder 无效）
      const dir = path.dirname(cacheFilePath);
      if (fs.existsSync(dir)) {
        await shell.openPath(dir);
        return {
          success: false,
          message: `未找到缓存文件 data_2，但已打开目录：\n${dir}\n请确认游戏已启动并打开过祈愿页面。`,
          path: dir,
        };
      }

      return {
        success: false,
        message: `未找到缓存目录：\n${dir}\n请确认游戏已启动过。`,
      };
    }
  } catch (error) {
    console.error('[clear-genshin-url-cache] error:', error);
    return { success: false, message: `操作失败: ${error.message}` };
  }
});

module.exports = { getGenshinWishUrl };
