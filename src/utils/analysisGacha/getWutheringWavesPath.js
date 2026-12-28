const { exec } = require('child_process');
const { ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const iconv = require('iconv-lite');
const { db } = require('../../app/database');
const { BrowserWindow, session } = require('electron');
const { extractWuwaGachaUrlFromLog } = require('./wuwaGachaLog');

// 注册表路径列表
const registryPaths = [
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKEY_CURRENT_USER\\SOFTWARE\\Wow6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKEY_CURRENT_USER\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
];

// 执行 REG QUERY 命令
function queryRegistryValue(regPath, keyName) {
    return new Promise((resolve, reject) => {
        const command = `reg query "${regPath}" /v ${keyName}`;
        exec(command, { encoding: 'binary' }, (err, stdout, stderr) => {
            if (err || stderr) {
                return reject(`注册表查询失败（${regPath}）: ${iconv.decode(stderr, 'gbk') || err.message}`);
            }

            // 将 stdout 从 GBK 转换为 UTF-8
            const decodedOutput = iconv.decode(Buffer.from(stdout, 'binary'), 'gbk');

            // 提取值
            const match = decodedOutput.match(new RegExp(`${keyName}\\s+REG_SZ\\s+(.+)`));
            if (match) {
                resolve(match[1].trim());
            } else {
                reject(`注册表值（${keyName}）未找到（${regPath}）`);
            }
        });
    });
}

// 同时安装国服和国际服时，按日志更新时间检查游戏库中的各个客户端。
async function gameLogPaths() {
    const rows = await new Promise((resolve, reject) => {
        db.all("SELECT path FROM games WHERE path LIKE '%Wuthering Waves.exe%'", (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
    const files = new Set(rows.map(row =>
        path.join(row.path.split(/Wuthering Waves\.exe/i)[0].trim(), 'Client', 'Saved', 'Logs', 'Client.log')));
    const candidates = await Promise.all([...files].map(async file => {
        const stat = await fs.promises.stat(file).catch(() => null);
        return stat?.isFile() ? { file, modified: stat.mtimeMs } : null;
    }));
    return candidates.filter(Boolean).sort((a, b) => b.modified - a.modified).map(item => item.file);
}

async function getGamePath() {
    const files = await gameLogPaths().catch(() => []);
    return files[0] || getRegistryLogPath();
}

async function getRegistryLogPath() {
    const errors = [];
    for (const basePath of registryPaths) {
        const fullPath = `${basePath}\\KRInstall Wuthering Waves`;
        try {
            const installPath = await queryRegistryValue(fullPath, 'InstallPath');
            return path.join(installPath, 'Wuthering Waves Game', 'Client', 'Saved', 'Logs', 'Client.log');
        } catch (regErr) {
            console.warn(regErr);
            errors.push(regErr);
        }
    }

    // 如果两种方式均失败，则抛出提示错误
    throw new Error(`无法自动定位游戏路径，请在游戏库中手动导入或者更新鸣潮信息（Wuthering Waves.exe）\n失败原因如下:\n- ${errors.join('\n- ')}`);
}

function getCloudGachaUrl() {
    return new Promise((resolve, reject) => openCloudGachaFallback(resolve, reject));
}

async function readLogBytes(filePath) {
    try {
        return await fs.promises.readFile(filePath);
    } catch (readError) {
        // 游戏仍占用日志时，先复制到临时文件再读；失败继续交给调用方尝试下一个日志。
        const tempLogFilePath = path.join(process.env.NEKO_GAME_FOLDER_PATH, 'Client_temp.log');
        try {
            await fs.promises.copyFile(filePath, tempLogFilePath);
            return await fs.promises.readFile(tempLogFilePath);
        } finally {
            await fs.promises.unlink(tempLogFilePath).catch(error => {
                console.warn('删除临时文件失败:', error.message);
            });
        }
    }
}

/**
 * 只从本地日志读取抽卡链接，不打开云游戏窗口。
 * 3.4+ 的 Client.log 使用社区逆向出的 XOR 混淆，helper 会同时兼容旧明文日志。
 */
async function extractLocalWuwaGachaUrl(logFilePath, selected) {
    const candidates = [logFilePath];
    if (path.basename(logFilePath).toLowerCase() === 'client.log') {
        candidates.push(path.join(path.dirname(logFilePath), 'Client-prev.log'));
        candidates.push(path.resolve(path.dirname(logFilePath), '..', '..', 'Binaries', 'Win64', 'ThirdParty',
            'KrPcSdk_Global', 'KRSDKRes', 'KRSDKWebView', 'debug.log'));
    }
    const errors = [];
    for (const filePath of candidates) {
        try {
            const bytes = await readLogBytes(filePath);
            const gachaUrl = extractWuwaGachaUrlFromLog(bytes, selected);
            if (gachaUrl) return gachaUrl;
            errors.push(path.basename(filePath) + ' 中未找到抽卡链接');
        } catch (error) {
            errors.push(path.basename(filePath) + ' 读取失败：' + error.message);
        }
    }
    throw new Error('无法从本地鸣潮日志读取抽卡链接（' + errors.join('；') + '）。请先在游戏内打开一次唤取记录。');
}

async function findLocalWuwaLink(selected) {
    const files = await gameLogPaths().catch(() => []);
    for (const file of files) {
        const link = await extractLocalWuwaGachaUrl(file, selected).catch(() => null);
        if (link) return link;
    }
    const fallback = await getRegistryLogPath();
    if (files.includes(fallback)) throw new Error('请在所选区服中打开唤取记录。');
    return extractLocalWuwaGachaUrl(fallback, selected);
}

// 读取本地日志失败时保留原来的云鸣潮自动抓取兜底。
async function extractGachaUrl(logFilePath) {
    try {
        return await extractLocalWuwaGachaUrl(logFilePath);
    } catch (localError) {
        console.warn('[本地日志] 读取抽卡链接失败，自动转向云鸣潮获取:', localError.message);
        try {
            return await getCloudGachaUrl();
        } catch (cloudError) {
            const message = cloudError instanceof Error ? cloudError.message : String(cloudError);
            throw new Error('本地日志读取失败：' + localError.message + '；云鸣潮获取失败：' + message);
        }
    }
}

/**
 * 云鸣潮纯手动抓包函数
 */
/**
 * 云鸣潮手动抓包函数（无边框 + 原生半透明右上角控制区 + 纯提示浮窗）
 */
function openCloudGachaFallback(resolve, reject) {
    const cloudSession = session.fromPartition('cloud_gacha');

    const cloudWin = new BrowserWindow({
        icon: path.join(__dirname, '../../assets/icon.ico'),
        width: 1150,
        height: 600,
        title: '云鸣潮参数获取',

        titleBarStyle: 'hidden',
        frame: false,
        alwaysOnTop: true,

        titleBarOverlay: {
            color: '#1e1f24cc',
            symbolColor: '#ffffff',
            height: 36
        },

        webPreferences: {
            session: cloudSession,
            nodeIntegration: false,
            contextIsolation: true
        }
    });

    cloudWin.loadURL('https://mc.kurogames.com/cloud/#/');

    cloudWin.webContents.on('did-finish-load', () => {
        const injectNoticeJs =
            "if (!document.getElementById('neko-capture-toast')) {" +
                "const style = document.createElement('style');" +
                "style.innerHTML = '" +
                    ".neko-toast { position: fixed; top: 20px; left: 50%; transform: translateX(-50%); background: rgba(30, 31, 36, 0.85); backdrop-filter: blur(12px); -webkit-backdrop-filter: blur(12px); border: 1px solid rgba(255, 255, 255, 0.15); border-radius: 14px; color: #ffffff; padding: 14px 24px; font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif; box-shadow: 0 12px 36px rgba(0, 0, 0, 0.4); z-index: 999998; display: flex; align-items: center; gap: 14px; max-width: 550px; -webkit-app-region: drag; cursor: move; animation: nekoFadeIn 0.3s ease; } " +
                    ".neko-toast-icon { font-size: 18px; color: #ff9800; -webkit-app-region: no-drag; } " +
                    ".neko-toast-content { flex: 1; line-height: 1.5; font-weight: 500; letter-spacing: 0.3px; user-select: none; } " +
                    ".neko-toast-close { background: none; border: none; color: rgba(255,255,255,0.5); cursor: pointer; font-size: 16px; padding: 0 4px; -webkit-app-region: no-drag; transition: color 0.2s; } " +
                    ".neko-toast-close:hover { color: #ffffff; } " +
                    "@keyframes nekoFadeIn { from { opacity: 0; transform: translate(-50%, -10px); } to { opacity: 1; transform: translate(-50%, 0); } }';" +
                "document.head.appendChild(style);" +

                "const toast = document.createElement('div');" +
                "toast.id = 'neko-capture-toast';" +
                "toast.className = 'neko-toast';" +
                "toast.innerHTML = '<span class=\"neko-toast-icon\">💡</span><div class=\"neko-toast-content\">请先登录库洛账号。登录成功后(无需开始游戏)，依次点击 <b>[工具] ➔ [唤取记录]</b>。进入页面后应用将自动抓取。</div><button class=\"neko-toast-close\" onclick=\"this.parentElement.remove()\">✕</button>';" +
                "document.body.appendChild(toast);" +
            "}";

        cloudWin.webContents.executeJavaScript(injectNoticeJs).catch(err => console.error('注入前端提示失败:', err));
    });

    // 拦截网络请求提取数据（保持不变）
    const filter = { urls: ['https://*/*query*'] };
    cloudSession.webRequest.onBeforeRequest(filter, (details, callback) => {
        if (details.uploadData && details.uploadData.length > 0) {
            try {
                const buffer = details.uploadData[0].bytes;
                if (buffer) {
                    const payload = JSON.parse(buffer.toString('utf8'));
                    if (payload.playerId && payload.cardPoolId) {
                        const urlParams = new URLSearchParams();
                        for (const key in payload) {
                            urlParams.append(key, payload[key]);
                        }
                        const reconstructedUrl = `https://aki-gm-resources.aki-game.com/aki/gacha/index.html#/record?${urlParams.toString()}`;
                        cloudSession.webRequest.onBeforeRequest(filter, null);
                        setTimeout(() => {
                            if (!cloudWin.isDestroyed()) cloudWin.close();
                            resolve(reconstructedUrl);
                        }, 500);
                    }
                }
            } catch (e) {
                console.error('解析载荷出错:', e);
            }
        }
        callback({ cancel: false });
    });

    cloudWin.on('closed', () => {
        reject('操作被取消或关闭窗口。');
    });
}

ipcMain.handle('clear-wuwa-url-cache', async () => {
  try {
    const logFilePath = await getGamePath(); // 返回Client.log

    // 日志文件存在：直接高亮
    if (logFilePath && fs.existsSync(logFilePath)) {
      shell.showItemInFolder(logFilePath);
      return {
        success: true,
        message: `已打开鸣潮日志文件位置\n${logFilePath}`,
        path: logFilePath,
      };
    }

    if (logFilePath) {
      const dir = path.dirname(logFilePath);
      if (fs.existsSync(dir)) {
        await shell.openPath(dir);
        return {
          success: false,
          message:
            `未找到日志文件 Client.log，但已打开目录：\n${dir}\n` +
            `请确认游戏已启动并生成日志（Client.log / Client-prev.log）。`,
          path: dir,
        };
      }
    }

    return {
      success: false,
      message: '无法定位鸣潮日志文件，请在游戏库中手动导入/更新 Wuthering Waves.exe 后重试。',
    };
  } catch (error) {
    console.error('[clear-wuwa-url-cache] error:', error);
    return { success: false, message: `操作失败: ${error.message}` };
  }
});


module.exports = { getGamePath, extractGachaUrl, findLocalWuwaLink, getCloudGachaUrl };
